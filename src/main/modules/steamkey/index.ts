import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { SKR, SKR_DEFAULT_CONFIG, type SkrAccountRef, type SkrConfig, type SkrLink, type SkrLog, type SkrState, type SkrStats } from '@shared/steamkey'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

export function setupSteamKey(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'steamkey')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: SkrConfig = { ...SKR_DEFAULT_CONFIG }
  let seen: string[] = []
  let cookieEnc: string | null = null // base64 of safeStorage blob (JSON {sessionid, steamLoginSecure})
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...SKR_DEFAULT_CONFIG, ...raw.config }
      if (Array.isArray(raw.seen)) seen = raw.seen.filter((x: unknown) => typeof x === 'string')
      if (typeof raw.cookieEnc === 'string') cookieEnc = raw.cookieEnc
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config, seen: seen.slice(-5000), cookieEnc }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const readCookies = (): { sessionid: string; steamLoginSecure: string } => {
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
  driver.setConfig(config)
  driver.setSeen(seen)
  {
    const c = readCookies()
    if (c.sessionid && c.steamLoginSecure) driver.setCookies(c.sessionid, c.steamLoginSecure)
  }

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
    accountId,
    accounts: accounts(),
    enabled,
    config,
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
    seen = list
    save()
  })
  driver.on('cookiesExpired', () => {
    cookieEnc = null
    save()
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
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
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
      enabled = on
      save()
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
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(SKR.disconnect, (): SkrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SKR.setEnabled, (_e, on: boolean): SkrState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(SKR.setConfig, (_e, patch: Partial<SkrConfig>): SkrState => {
    config = { ...config, ...(patch || {}) }
    config.delaySeconds = Math.max(1, Number(config.delaySeconds) || 4)
    config.maxFailuresPerHour = Math.max(1, Number(config.maxFailuresPerHour) || 35)
    config.cooldownMinutes = Math.max(1, Number(config.cooldownMinutes) || 60)
    config.maxFailsPerMessage = Math.max(0, Number(config.maxFailsPerMessage) || 0)
    save()
    driver.setConfig(config)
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
    cookieEnc = safeStorage.encryptString(JSON.stringify({ sessionid: sid, steamLoginSecure: sls })).toString('base64')
    save()
    driver.setCookies(sid, sls)
    logs = [{ level: 'success' as const, text: 'cookies Steam enregistrés (chiffrés).', at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
    return state()
  })
  ipcMain.handle(SKR.clearCookies, (): SkrState => {
    cookieEnc = null
    save()
    driver.setCookies('', '')
    push()
    return state()
  })
  ipcMain.handle(SKR.clearSeen, (): SkrState => {
    seen = []
    driver.setSeen([])
    save()
    push()
    return state()
  })
  ipcMain.handle(SKR.clearLog, (): SkrState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Steam Key Redeemer prêt')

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
