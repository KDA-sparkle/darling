import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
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
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

// What the per-account store keeps for each account: session hashes are
// account-specific, so the trusted list and history live with the config.
interface Stored {
  config: SgConfig
  trusted: string[]
  history: SgHistory[]
}

const STORED_DEFAULT = (): Stored => ({ config: { ...SG_DEFAULT_CONFIG }, trusted: [], history: [] })

function sanitizeStored(c: Stored): Stored {
  const config = { ...SG_DEFAULT_CONFIG, ...(c.config && typeof c.config === 'object' ? c.config : {}) }
  config.interval = Math.max(10, Number(config.interval) || 10)
  return {
    config,
    trusted: Array.isArray(c.trusted) ? c.trusted.filter((x: unknown) => typeof x === 'string') : [],
    history: Array.isArray(c.history) ? c.history.slice(0, MAX_HISTORY) : []
  }
}

export function setupSessionGuard(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'sessionguard')
  const file = join(dir, 'config.json')

  // Legacy flat file { accountId, enabled, config, trusted, history }: read it
  // before the store (whose own migration only knows `config`) and seed it.
  let legacy: { id: string; enabled: boolean; stored: Stored } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && !raw.accounts && typeof raw.accountId === 'string') {
        legacy = {
          id: raw.accountId,
          enabled: raw.enabled === true,
          stored: sanitizeStored({ config: raw.config, trusted: raw.trusted, history: raw.history })
        }
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own guard settings, trusted sessions and history.
  const store = createPerAccountStore<Stored>({
    module: 'sessionguard',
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

  const driver = new (SessionGuardDriver as unknown as { new (): DriverLike })()

  const syncGuard = (): void => {
    const c = cur()
    driver.setGuard(c.config.enforce, c.config.interval, c.trusted)
  }
  // Load the current account's guard + on/off into the driver. Only called
  // while the driver holds no client (startup, account switch), so it never
  // starts the loop by itself.
  const applyToDriver = (): void => {
    syncGuard()
    driver.setEnabled(store.getEnabled(currentId()))
  }
  applyToDriver()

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
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    config: cur().config,
    trusted: cur().trusted,
    sessions,
    history: cur().history,
    pendingMfa,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(SG.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('sessions', (list) => {
    const trusted = cur().trusted
    sessions = list.map((s) => ({ ...s, trusted: s.current || trusted.includes(s.hash) }))
    push()
  })
  driver.on('history', (h) => {
    patchCur({ history: [h, ...cur().history].slice(0, MAX_HISTORY) })
    push()
  })
  driver.on('baseline', (hashes) => {
    const set = new Set([...cur().trusted, ...hashes])
    patchCur({ trusted: [...set] })
    syncGuard()
    push()
  })
  driver.on('mfa', (p) => {
    pendingMfa = p
    push()
  })
  driver.on('autoDisabled', () => {
    store.setEnabled(currentId(), false)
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
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Live sessions / pending 2FA belonged to the previous account.
      sessions = []
      pendingMfa = false
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
      // The driver only re-arms its first-poll baseline in its own
      // disconnect(), not on dropClient (the hub path). An account with no
      // trusted sessions yet must get its baseline instead of having its
      // existing sessions kicked by "enforce".
      if (!cur().trusted.length) (driver as unknown as { baselineDone: boolean }).baselineDone = false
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(SG.disconnect, (): SgState => {
    consumer.disconnect()
    sessions = []
    return state()
  })
  ipcMain.handle(SG.setEnabled, (_e, on: boolean): SgState => {
    store.setEnabled(currentId(), !!on)
    syncGuard()
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(SG.setConfig, (_e, patch: Partial<SgConfig>): SgState => {
    patchCur({ config: { ...cur().config, ...(patch || {}) } })
    syncGuard()
    push()
    return state()
  })
  ipcMain.handle(SG.listSessions, async (): Promise<SgState> => {
    await driver.listSessions()
    return state()
  })
  ipcMain.handle(SG.trust, (_e, hash: string): SgState => {
    const trusted = cur().trusted
    if (hash && !trusted.includes(hash)) {
      patchCur({ trusted: [...trusted, hash] })
      syncGuard()
    }
    sessions = sessions.map((s) => (s.hash === hash ? { ...s, trusted: true } : s))
    push()
    return state()
  })
  ipcMain.handle(SG.untrust, (_e, hash: string): SgState => {
    patchCur({ trusted: cur().trusted.filter((h) => h !== hash) })
    syncGuard()
    sessions = sessions.map((s) => (s.hash === hash ? { ...s, trusted: s.current } : s))
    push()
    return state()
  })
  ipcMain.handle(SG.trustAll, (): SgState => {
    const set = new Set([...cur().trusted, ...sessions.filter((s) => !s.current).map((s) => s.hash)])
    patchCur({ trusted: [...set] })
    syncGuard()
    sessions = sessions.map((s) => ({ ...s, trusted: true }))
    push()
    return state()
  })
  ipcMain.handle(SG.untrustAll, (): SgState => {
    patchCur({ trusted: [] })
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
    patchCur({ history: [] })
    push()
    return state()
  })
  ipcMain.handle(SG.clearLog, (): SgState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Session Guard prêt (config par compte)')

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
