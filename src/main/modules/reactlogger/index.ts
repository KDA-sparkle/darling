import { BrowserWindow, ipcMain } from 'electron'
import { RL, type RlAccountRef, type RlConfig, type RlEvent, type RlLink, type RlState } from '@shared/reactlogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import ReactionLoggerDriver from './react.js'

const flog = moduleLog('reactlogger')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: RlConfig = { webhookUrl: '', mode: 'all', channels: [], logRemove: false }

function cleanId(raw: string): string {
  return String(raw || '').replace(/[<@!#&>]/g, '').trim()
}

function sanitize(c: RlConfig): RlConfig {
  const channels: string[] = []
  if (Array.isArray(c.channels)) {
    for (const raw of c.channels) {
      const id = cleanId(String(raw ?? ''))
      if (/^\d{5,25}$/.test(id) && !channels.includes(id)) channels.push(id)
    }
  }
  return {
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    mode: c.mode === 'monitored' ? 'monitored' : 'all',
    channels: channels.slice(0, 100),
    logRemove: c.logRemove === true
  }
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<RlConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: (e: RlEvent) => void): void
}

export function setupReactLogger(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B).
  const store = createPerAccountStore<RlConfig>({
    module: 'reactlogger',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const driver = new (ReactionLoggerDriver as unknown as { new (): DriverLike })()

  let link: RlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  // Live reaction feed, kept per account in memory (reset on restart).
  const feed = new Map<string, RlEvent[]>()
  let logs: RlState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const eventsFor = (id: string | null): RlEvent[] => {
    if (!id) return []
    let e = feed.get(id)
    if (!e) {
      e = []
      feed.set(id, e)
    }
    return e
  }
  const accounts = (): RlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): RlState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), events: eventsFor(id), logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(RL.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('reaction', (e) => {
    const id = currentId()
    if (id) feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
    push()
  })

  // Shared connection: this feature acquires / releases the account's single
  // selfbot login through the hub instead of opening its own.
  const consumer = makeConsumer({
    id: 'reactlogger',
    nameKey: 'mod.reactlogger.name',
    getActivity: () => ({ count: eventsFor(currentId()).length, labelKey: 'sbact.reactions' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      applyToDriver()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(RL.getState, (): RlState => state())
  ipcMain.handle(RL.setAccount, (_e, id: string | null): RlState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(RL.setConfig, (_e, patch: Partial<RlConfig>): RlState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(RL.connect, async (): Promise<RlState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(RL.disconnect, (): RlState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(RL.addChannel, (_e, channelId: string): RlState => {
    const id = cleanId(channelId)
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.channels.includes(id)) {
      store.patchConfig(currentId(), { channels: [...cfg.channels, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(RL.removeChannel, (_e, channelId: string): RlState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { channels: cfg.channels.filter((c) => c !== id) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(RL.test, async () => driver.test())
  ipcMain.handle(RL.clearFeed, (): RlState => {
    const id = currentId()
    if (id) feed.set(id, [])
    return state()
  })
  ipcMain.handle(RL.clearLog, (): RlState => {
    logs = []
    return state()
  })

  flog.info('module Reaction Logger prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(RL.getState)
    ipcMain.removeHandler(RL.setAccount)
    ipcMain.removeHandler(RL.setConfig)
    ipcMain.removeHandler(RL.connect)
    ipcMain.removeHandler(RL.disconnect)
    ipcMain.removeHandler(RL.addChannel)
    ipcMain.removeHandler(RL.removeChannel)
    ipcMain.removeHandler(RL.test)
    ipcMain.removeHandler(RL.clearFeed)
    ipcMain.removeHandler(RL.clearLog)
  }
}
