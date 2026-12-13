import { BrowserWindow, ipcMain } from 'electron'
import { PA, PA_DEFAULT_CONFIG, type PaAccountRef, type PaConfig, type PaLink, type PaLog, type PaState } from '@shared/pingread'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import PingReadDriver from './pingread.js'

const flog = moduleLog('pingread')
const MAX_LOGS = 80

interface StatusEvent {
  link: PaLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface ReadEvent {
  guild: string
  author: string
  at: number
  guildId?: string
  channelId?: string
  messageId?: string
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: PaConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'read', cb: (r: ReadEvent) => void): void
}

interface Activity {
  count: number
  logs: PaLog[]
}

export function setupPingRead(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // auto-read settings and its own read history.
  const store = createPerAccountStore<PaConfig>({
    module: 'pingread',
    defaults: { ...PA_DEFAULT_CONFIG }
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { count: 0, logs: [] }
    let a = activity.get(id)
    if (!a) {
      a = { count: 0, logs: [] }
      activity.set(id, a)
    }
    return a
  }

  const driver = new (PingReadDriver as unknown as { new (): DriverLike })()
  // Load the current account's config + on/off into the driver.
  // Only called while the driver holds no client (startup, account switch),
  // so it never starts a loop by itself.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  let link: PaLink = 'offline'
  let tag: string | null = null
  let error: string | null = null

  const accounts = (): PaAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PaState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    config: store.getConfig(currentId()),
    readCount: actFor(currentId()).count,
    logs: actFor(currentId()).logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PA.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('read', (r) => {
    const a = actFor(currentId())
    a.count += 1
    a.logs = [
      { guild: r.guild, author: r.author, at: r.at, guildId: r.guildId, channelId: r.channelId, messageId: r.messageId },
      ...a.logs
    ].slice(0, MAX_LOGS)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'pingread',
    nameKey: 'mod.pingread.name',
    getActivity: () => ({ count: actFor(currentId()).count, labelKey: 'sbact.read' }),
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
  ipcMain.handle(PA.getState, (): PaState => state())
  ipcMain.handle(PA.setAccount, (_e, id: string | null): PaState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(PA.connect, async (): Promise<PaState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(PA.disconnect, (): PaState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(PA.setEnabled, (_e, on: boolean): PaState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(PA.setConfig, (_e, patch: Partial<PaConfig>): PaState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(PA.clearLog, (): PaState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    return state()
  })

  flog.info('module Ping Auto Read prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(PA.getState)
    ipcMain.removeHandler(PA.setAccount)
    ipcMain.removeHandler(PA.connect)
    ipcMain.removeHandler(PA.disconnect)
    ipcMain.removeHandler(PA.setEnabled)
    ipcMain.removeHandler(PA.setConfig)
    ipcMain.removeHandler(PA.clearLog)
  }
}
