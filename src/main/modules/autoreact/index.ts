import { BrowserWindow, ipcMain } from 'electron'
import { AR, type ArAccountRef, type ArConfig, type ArLink, type ArState } from '@shared/autoreact'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import AutoReactDriver from './react.js'

const flog = moduleLog('autoreact')
const MAX_LOGS = 60

const DEFAULT_CONFIG: ArConfig = {
  enabled: false,
  mode: 'mirror',
  emojis: ['👍'],
  guildId: '',
  channelIds: [],
  targetUserId: '',
  delaySeconds: 0,
  ignoreBots: true
}

interface StatusEvent {
  link: ArLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  disconnect(): void
  setConfig(config: ArConfig): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: () => void): void
}

function sanitizeConfig(c: ArConfig): ArConfig {
  const next = { ...c }
  next.enabled = c.enabled === true
  if (Array.isArray(next.emojis)) next.emojis = next.emojis.slice(0, 5)
  return next
}

export function setupAutoReact(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // Auto React settings. The driver reads `config.enabled`, so that flag stays
  // the source of truth; the store's per-account enabled flag mirrors it.
  const store = createPerAccountStore<ArConfig>({
    module: 'autoreact',
    defaults: { ...DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  // Legacy files kept `enabled` inside the config only: mirror it once.
  for (const id of store.accountIds()) {
    const on = store.getConfig(id).enabled
    if (store.getEnabled(id) !== on) store.setEnabled(id, on)
  }

  // Reaction counters, kept per account in memory (reset on restart).
  const reactions = new Map<string, number>()

  const driver = new (AutoReactDriver as unknown as { new (): DriverLike })()

  let link: ArLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: ArState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()

  // Push the current account's config (enabled included) into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const accounts = (): ArAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ArState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      reactions: id ? (reactions.get(id) ?? 0) : 0,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(AR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('reaction', () => {
    const id = currentId()
    if (id) reactions.set(id, (reactions.get(id) ?? 0) + 1)
    push()
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'autoreact',
    nameKey: 'mod.autoreact.name',
    getActivity: () => ({ count: reactions.get(currentId() ?? '') ?? 0, labelKey: 'sbact.reactions' }),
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
    // Panel toggle on = connect AND start reacting; off = stop + disconnect.
    onActiveChange: (on) => {
      const id = currentId()
      store.patchConfig(id, { enabled: on })
      store.setEnabled(id, on)
      applyToDriver()
      push()
    }
  })

  ipcMain.handle(AR.getState, (): ArState => state())
  ipcMain.handle(AR.setAccount, (_e, id: string | null): ArState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AR.setConfig, (_e, patch: Partial<ArConfig>): ArState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    store.setEnabled(id, next.enabled)
    applyToDriver()
    return state()
  })
  ipcMain.handle(AR.connect, async (): Promise<ArState> => {
    applyToDriver()
    await consumer.connect()
    return state()
  })
  ipcMain.handle(AR.disconnect, (): ArState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AR.clearLog, (): ArState => {
    logs = []
    return state()
  })

  flog.info('module Auto React prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AR.getState)
    ipcMain.removeHandler(AR.setAccount)
    ipcMain.removeHandler(AR.setConfig)
    ipcMain.removeHandler(AR.connect)
    ipcMain.removeHandler(AR.disconnect)
    ipcMain.removeHandler(AR.clearLog)
  }
}
