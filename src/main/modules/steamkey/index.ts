import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { SKR, SKR_DEFAULT_CONFIG, type SkrAccountRef, type SkrConfig, type SkrLink, type SkrLog, type SkrState, type SkrStats } from '@shared/steamkey'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import { cleanIdList } from '../../selfbot/idList'
import SteamKeyDriver from './steamkey.js'

const flog = moduleLog('steamkey')
const MAX_LOGS = 80

interface StatusEvent {
  link: SkrLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: SkrConfig): void
  setEnabled(on: boolean): void
  setCookies(sessionid: string, steamLoginSecure: string): void
  setSeen(list: string[]): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: SkrLog) => void): void
  on(event: 'stats', cb: (s: SkrStats) => void): void
  on(event: 'paused', cb: (until: number) => void): void
  on(event: 'seen', cb: (list: string[]) => void): void
  on(event: 'cookiesExpired', cb: () => void): void
}

// What the per-account store keeps for each account: its own config, the keys
// it has already seen, and its own (encrypted) Steam cookies.
interface Stored {
  config: SkrConfig
  seen: string[]
  cookieEnc: string | null // base64 of safeStorage blob (JSON {sessionid, steamLoginSecure})
}

const STORED_DEFAULT = (): Stored => ({ config: { ...SKR_DEFAULT_CONFIG }, seen: [], cookieEnc: null })

function sanitizeStored(c: Stored): Stored {
  const config = { ...SKR_DEFAULT_CONFIG, ...(c.config && typeof c.config === 'object' ? c.config : {}) }
  config.delaySeconds = Math.max(1, Number(config.delaySeconds) || 4)
  config.maxFailuresPerHour = Math.max(1, Number(config.maxFailuresPerHour) || 35)
  config.cooldownMinutes = Math.max(1, Number(config.cooldownMinutes) || 60)
  config.maxFailsPerMessage = Math.max(0, Number(config.maxFailsPerMessage) || 0)
  return {
    config,
    seen: Array.isArray(c.seen) ? c.seen.filter((x: unknown) => typeof x === 'string').slice(-5000) : [],
    cookieEnc: typeof c.cookieEnc === 'string' ? c.cookieEnc : null
  }
}

export function setupSteamKey(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'steamkey')
  const file = join(dir, 'config.json')

  // Legacy flat file { accountId, enabled, config, seen, cookieEnc }: read it
  // before the store (whose own migration only knows `config`) and seed it.
  let legacy: { id: string; enabled: boolean; stored: Stored } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && !raw.accounts && typeof raw.accountId === 'string') {
        legacy = {
          id: raw.accountId,
          enabled: raw.enabled === true,
          stored: sanitizeStored({ config: raw.config, seen: raw.seen, cookieEnc: raw.cookieEnc })
        }
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Per-account config + enabled (hub rework, Option B).
  const store = createPerAccountStore<Stored>({
    module: 'steamkey',
    defaults: STORED_DEFAULT(),
    sanitize: sanitizeStored
  })
  if (legacy) {
    store.setConfig(legacy.id, legacy.stored)
    store.setEnabled(legacy.id, legacy.enabled)
    flog.info('ancienne config reprise sur son compte')
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const cur = (): Stored => store.getConfig(currentId())
  const patchCur = (p: Partial<Stored>): Stored => store.patchConfig(currentId(), p)

  const readCookiesFor = (id: string | null): { sessionid: string; steamLoginSecure: string } => {
    const cookieEnc = store.getConfig(id).cookieEnc
    if (!cookieEnc) return { sessionid: '', steamLoginSecure: '' }
    try {
      const json = safeStorage.decryptString(Buffer.from(cookieEnc, 'base64'))
      const obj = JSON.parse(json)
      return { sessionid: String(obj.sessionid || ''), steamLoginSecure: String(obj.steamLoginSecure || '') }
    } catch {
      return { sessionid: '', steamLoginSecure: '' }
    }
  }
  const cookiesSet = (id: string | null): boolean => {
    const c = readCookiesFor(id)
    return !!(c.sessionid && c.steamLoginSecure)
  }

  // Live stats, pause deadline and logs kept per account, so every enabled
  // account redeems on its own login at once (hub rework, Phase 3). Redeeming is
  // coupled to the connection.
  const statsByAcct = new Map<string, SkrStats>()
  const statsFor = (id: string | null): SkrStats => (id ? statsByAcct.get(id) ?? { ok: 0, failed: 0, owned: 0, queued: 0 } : { ok: 0, failed: 0, owned: 0, queued: 0 })
  const pausedByAcct = new Map<string, number>()
  const pausedFor = (id: string | null): number => (id ? pausedByAcct.get(id) ?? 0 : 0)
  const logsByAcct = new Map<string, SkrLog[]>()
  const logsFor = (id: string | null): SkrLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): SkrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SkrState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as SkrLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: id ? multi.isActiveFor(id) : false,
      config: store.getConfig(id).config,
      cookiesSet: cookiesSet(id),
      stats: statsFor(id),
      pausedUntil: pausedFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SKR.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }
  const addLog = (id: string, entry: SkrLog): void => {
    logsByAcct.set(id, [entry, ...logsFor(id)].slice(0, MAX_LOGS))
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (SteamKeyDriver as unknown as { new (): DriverLike })()
    driver.on('stats', (s) => {
      statsByAcct.set(id, s)
      sendIfSelected(id)
    })
    driver.on('paused', (until) => {
      pausedByAcct.set(id, until)
      sendIfSelected(id)
    })
    driver.on('seen', (list) => {
      store.patchConfig(id, { seen: list })
    })
    driver.on('cookiesExpired', () => {
      store.patchConfig(id, { cookieEnc: null })
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      addLog(id, l)
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Stored>({
    id: 'steamkey',
    nameKey: 'mod.steamkey.name',
    store,
    createDriver,
    // Connecting starts redeeming: load config, seen keys and cookies, then arm.
    onAttach: (id, driver) => {
      const d = driver as DriverLike
      const c = store.getConfig(id)
      d.setConfig(c.config)
      d.setSeen(c.seen)
      const ck = readCookiesFor(id)
      if (ck.sessionid && ck.steamLoginSecure) d.setCookies(ck.sessionid, ck.steamLoginSecure)
      else d.setCookies('', '')
      d.setEnabled(true)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(SKR.getState, (): SkrState => state())
  ipcMain.handle(SKR.setAccount, (_e, id: string | null): SkrState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(SKR.connect, async (): Promise<SkrState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(SKR.disconnect, (): SkrState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(SKR.setEnabled, async (_e, on: boolean): Promise<SkrState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(SKR.setConfig, (_e, patch: Partial<SkrConfig>): SkrState => {
    const id = currentId()
    const next = patchCur({ config: { ...cur().config, ...(patch || {}) } })
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next.config)
    push()
    return state()
  })
  ipcMain.handle(SKR.setCookies, (_e, sessionid: string, steamLoginSecure: string): SkrState => {
    const id = currentId()
    const sid = String(sessionid || '').trim()
    const sls = String(steamLoginSecure || '').trim()
    if (!sid || !sls) return state()
    if (!safeStorage.isEncryptionAvailable()) {
      flog.error('chiffrement OS indisponible, cookies non enregistrés.')
      if (id) addLog(id, { level: 'error' as const, text: 'chiffrement indisponible sur cette machine, cookies non enregistrés.', at: Date.now() })
      push()
      return state()
    }
    patchCur({ cookieEnc: safeStorage.encryptString(JSON.stringify({ sessionid: sid, steamLoginSecure: sls })).toString('base64') })
    ;(multi.driverFor(id) as DriverLike | null)?.setCookies(sid, sls)
    if (id) addLog(id, { level: 'success' as const, text: 'cookies Steam enregistrés (chiffrés).', at: Date.now() })
    push()
    return state()
  })
  ipcMain.handle(SKR.clearCookies, (): SkrState => {
    const id = currentId()
    patchCur({ cookieEnc: null })
    ;(multi.driverFor(id) as DriverLike | null)?.setCookies('', '')
    push()
    return state()
  })
  ipcMain.handle(SKR.clearSeen, (): SkrState => {
    const id = currentId()
    patchCur({ seen: [] })
    ;(multi.driverFor(id) as DriverLike | null)?.setSeen([])
    push()
    return state()
  })
  ipcMain.handle(SKR.clearLog, (): SkrState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Steam Key Redeemer prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('steamkey', {
    fields: [
      { kind: 'select', key: 'mode', label: 'Où chercher les clés', labelEn: 'Where to look for keys', options: [{ value: 'allowlist', label: 'Seulement la liste', labelEn: 'Only the list' }, { value: 'all', label: 'Partout', labelEn: 'Everywhere' }] },
      { kind: 'toggle', key: 'watchDms', label: 'Surveiller les MP', labelEn: 'Watch DMs' },
      { kind: 'number', key: 'delaySeconds', label: 'Délai entre essais (s)', labelEn: 'Delay between tries (s)', min: 1, max: 600, step: 1 },
      { kind: 'number', key: 'maxFailuresPerHour', label: 'Échecs max par heure', labelEn: 'Max failures per hour', min: 1, max: 50, step: 1 },
      { kind: 'number', key: 'cooldownMinutes', label: 'Pause après la limite (min)', labelEn: 'Pause after the limit (min)', min: 1, max: 1440, step: 1 },
      { kind: 'number', key: 'maxFailsPerMessage', label: 'Clés invalides max par message (0 = sans limite)', labelEn: 'Max invalid keys per message (0 = no limit)', min: 0, max: 50, step: 1 },
      { kind: 'list', key: 'guildIds', label: 'Serveurs surveillés (IDs)', labelEn: 'Watched servers (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du serveur' },
      { kind: 'list', key: 'channelIds', label: 'Salons surveillés (IDs)', labelEn: 'Watched channels (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du salon' }
    ],
    read: (accountId) => store.getConfig(accountId).config,
    apply: (accountId, key, value) => {
      const s = store.getConfig(accountId)
      const v = Array.isArray(value) ? cleanIdList(value) : value
      const next = store.patchConfig(accountId, { config: { ...s.config, [key]: v } as SkrConfig })
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(next.config)
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(SKR)) {
      if (ch !== SKR.event) ipcMain.removeHandler(ch)
    }
  }
}
