import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  SG,
  SG_DEFAULT_CONFIG,
  type SgAccountRef,
  type SgConfig,
  type SgHistory,
  type SgLink,
  type SgLog,
  type SgSession,
  type SgState
} from '@shared/sessionguard'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import SessionGuardDriver from './sessionguard.js'

const flog = moduleLog('sessionguard')
const MAX_LOGS = 80
const MAX_HISTORY = 40

interface StatusEvent {
  link: SgLink
  tag: string | null
  error: string | null
}
interface DriverSession {
  hash: string
  platform: string
  os: string
  location: string
  client: string
  lastUsed: string
  current: boolean
  trusted: boolean
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setGuard(enforce: boolean, interval: number, trusted: string[]): void
  setEnabled(on: boolean): void
  disconnect(): void
  listSessions(): Promise<void>
  completeMfa(code: string): Promise<boolean>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: SgLog) => void): void
  on(event: 'sessions', cb: (s: DriverSession[]) => void): void
  on(event: 'history', cb: (h: SgHistory) => void): void
  on(event: 'baseline', cb: (hashes: string[]) => void): void
  on(event: 'mfa', cb: (pending: boolean) => void): void
  on(event: 'autoDisabled', cb: () => void): void
}

export function setupSessionGuard(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'sessionguard')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: SgConfig = { ...SG_DEFAULT_CONFIG }
  let trusted: string[] = []
  let history: SgHistory[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...SG_DEFAULT_CONFIG, ...raw.config }
      if (Array.isArray(raw.trusted)) trusted = raw.trusted.filter((x: unknown) => typeof x === 'string')
      if (Array.isArray(raw.history)) history = raw.history
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config, trusted, history }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (SessionGuardDriver as unknown as { new (): DriverLike })()
  driver.setGuard(config.enforce, config.interval, trusted)

  let link: SgLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let sessions: SgSession[] = []
  let pendingMfa = false
  let logs: SgLog[] = []

  const accounts = (): SgAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SgState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    trusted,
    sessions,
    history,
    pendingMfa,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(SG.event, state())
  }

  const syncGuard = (): void => driver.setGuard(config.enforce, config.interval, trusted)

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('sessions', (list) => {
    sessions = list.map((s) => ({ ...s, trusted: s.current || trusted.includes(s.hash) }))
    push()
  })
  driver.on('history', (h) => {
    history = [h, ...history].slice(0, MAX_HISTORY)
    save()
    push()
  })
  driver.on('baseline', (hashes) => {
    const set = new Set([...trusted, ...hashes])
    trusted = [...set]
    save()
    syncGuard()
    push()
  })
  driver.on('mfa', (p) => {
    pendingMfa = p
    push()
  })
  driver.on('autoDisabled', () => {
    enabled = false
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
    id: 'sessionguard',
    nameKey: 'mod.sessionguard.name',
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
      syncGuard()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(SG.getState, (): SgState => state())
  ipcMain.handle(SG.setAccount, (_e, id: string | null): SgState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SG.connect, async (): Promise<SgState> => {
    await consumer.connect()
    syncGuard()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(SG.disconnect, (): SgState => {
    consumer.disconnect()
    sessions = []
    return state()
  })
  ipcMain.handle(SG.setEnabled, (_e, on: boolean): SgState => {
    enabled = !!on
    save()
    syncGuard()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(SG.setConfig, (_e, patch: Partial<SgConfig>): SgState => {
    config = { ...config, ...(patch || {}) }
    config.interval = Math.max(10, Number(config.interval) || 10)
    save()
    syncGuard()
    push()
    return state()
  })
  ipcMain.handle(SG.listSessions, async (): Promise<SgState> => {
    await driver.listSessions()
    return state()
  })
  ipcMain.handle(SG.trust, (_e, hash: string): SgState => {
    if (hash && !trusted.includes(hash)) {
      trusted = [...trusted, hash]
      save()
      syncGuard()
    }
    sessions = sessions.map((s) => (s.hash === hash ? { ...s, trusted: true } : s))
    push()
    return state()
  })
  ipcMain.handle(SG.untrust, (_e, hash: string): SgState => {
    trusted = trusted.filter((h) => h !== hash)
    save()
    syncGuard()
    sessions = sessions.map((s) => (s.hash === hash ? { ...s, trusted: s.current } : s))
    push()
    return state()
  })
  ipcMain.handle(SG.trustAll, (): SgState => {
    const set = new Set([...trusted, ...sessions.filter((s) => !s.current).map((s) => s.hash)])
    trusted = [...set]
    save()
    syncGuard()
    sessions = sessions.map((s) => ({ ...s, trusted: true }))
    push()
    return state()
  })
  ipcMain.handle(SG.untrustAll, (): SgState => {
    trusted = []
    save()
    syncGuard()
    sessions = sessions.map((s) => ({ ...s, trusted: s.current }))
    push()
    return state()
  })
  ipcMain.handle(SG.submitMfa, async (_e, code: string): Promise<SgState> => {
    await driver.completeMfa(code)
    return state()
  })
  ipcMain.handle(SG.clearHistory, (): SgState => {
    history = []
    save()
    push()
    return state()
  })
  ipcMain.handle(SG.clearLog, (): SgState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Session Guard prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(SG)) {
      if (ch !== SG.event) ipcMain.removeHandler(ch)
    }
  }
}
