import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { SKR, SKR_DEFAULT_CONFIG, type SkrAccountRef, type SkrConfig, type SkrLink, type SkrLog, type SkrState, type SkrStats } from '@shared/steamkey'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

  const readCookies = (): { sessionid: string; steamLoginSecure: string } => {
    const cookieEnc = cur().cookieEnc
    if (!cookieEnc) return { sessionid: '', steamLoginSecure: '' }
    try {
      const json = safeStorage.decryptString(Buffer.from(cookieEnc, 'base64'))
      const obj = JSON.parse(json)
      return { sessionid: String(obj.sessionid || ''), steamLoginSecure: String(obj.steamLoginSecure || '') }
    } catch {
      return { sessionid: '', steamLoginSecure: '' }
    }
  }
  const cookiesSet = (): boolean => {
    const c = readCookies()
    return !!(c.sessionid && c.steamLoginSecure)
  }

  const driver = new (SteamKeyDriver as unknown as { new (): DriverLike })()
  // Load the current account's config, seen keys, cookies and on/off into the
  // driver. Only called while the driver holds no client (startup, account
  // switch): pump() stops at once when offline, so nothing is redeemed here.
  const applyToDriver = (): void => {
    const c = cur()
    driver.setConfig(c.config)
    driver.setSeen(c.seen)
    const ck = readCookies()
    if (ck.sessionid && ck.steamLoginSecure) driver.setCookies(ck.sessionid, ck.steamLoginSecure)
    else driver.setCookies('', '')
    driver.setEnabled(store.getEnabled(currentId()))
  }
  applyToDriver()

  let link: SkrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let stats: SkrStats = { ok: 0, failed: 0, owned: 0, queued: 0 }
  let pausedUntil = 0
  let logs: SkrLog[] = []

  const accounts = (): SkrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SkrState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    config: cur().config,
    cookiesSet: cookiesSet(),
    stats,
    pausedUntil,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(SKR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('stats', (s) => {
    stats = s
    push()
  })
  driver.on('paused', (until) => {
    pausedUntil = until
    push()
  })
  driver.on('seen', (list) => {
    patchCur({ seen: list })
  })
  driver.on('cookiesExpired', () => {
    patchCur({ cookieEnc: null })
    push()
  })
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'steamkey',
    nameKey: 'mod.steamkey.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(SKR.getState, (): SkrState => state())
  ipcMain.handle(SKR.setAccount, (_e, id: string | null): SkrState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SKR.connect, async (): Promise<SkrState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(SKR.disconnect, (): SkrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SKR.setEnabled, (_e, on: boolean): SkrState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(SKR.setConfig, (_e, patch: Partial<SkrConfig>): SkrState => {
    driver.setConfig(patchCur({ config: { ...cur().config, ...(patch || {}) } }).config)
    push()
    return state()
  })
  ipcMain.handle(SKR.setCookies, (_e, sessionid: string, steamLoginSecure: string): SkrState => {
    const sid = String(sessionid || '').trim()
    const sls = String(steamLoginSecure || '').trim()
    if (!sid || !sls) return state()
    if (!safeStorage.isEncryptionAvailable()) {
      flog.error('chiffrement OS indisponible, cookies non enregistrés.')
      logs = [{ level: 'error' as const, text: 'chiffrement indisponible sur cette machine, cookies non enregistrés.', at: Date.now() }, ...logs].slice(0, MAX_LOGS)
      push()
      return state()
    }
    patchCur({ cookieEnc: safeStorage.encryptString(JSON.stringify({ sessionid: sid, steamLoginSecure: sls })).toString('base64') })
    driver.setCookies(sid, sls)
    logs = [{ level: 'success' as const, text: 'cookies Steam enregistrés (chiffrés).', at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
    return state()
  })
  ipcMain.handle(SKR.clearCookies, (): SkrState => {
    patchCur({ cookieEnc: null })
    driver.setCookies('', '')
    push()
    return state()
  })
  ipcMain.handle(SKR.clearSeen, (): SkrState => {
    patchCur({ seen: [] })
    driver.setSeen([])
    push()
    return state()
  })
  ipcMain.handle(SKR.clearLog, (): SkrState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Steam Key Redeemer prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(SKR)) {
      if (ch !== SKR.event) ipcMain.removeHandler(ch)
    }
  }
}
