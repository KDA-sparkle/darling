import { BrowserWindow, ipcMain } from 'electron'
import { TR, TR_DEFAULT_CONFIG, type TrAccountRef, type TrConfig, type TrLink, type TrLog, type TrState } from '@shared/ticketreply'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import TicketReplyDriver from './ticketreply.js'

const flog = moduleLog('ticketreply')
const MAX_LOGS = 60

interface StatusEvent {
  link: TrLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface RepliedEvent {
  guild: string
  channel: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: TrConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  listGuilds(): { id: string; name: string }[]
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'replied', cb: (r: RepliedEvent) => void): void
}

interface Activity {
  count: number
  logs: TrLog[]
}

export function setupTicketReply(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // ticket reply settings and its own reply history.
  const store = createPerAccountStore<TrConfig>({
    module: 'ticketreply',
    defaults: { ...TR_DEFAULT_CONFIG }
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const fresh = (): Activity => ({ count: 0, logs: [] })
  const actFor = (id: string | null): Activity => {
    if (!id) return fresh()
    let a = activity.get(id)
    if (!a) {
      a = fresh()
      activity.set(id, a)
    }
    return a
  }

  const driver = new (TicketReplyDriver as unknown as { new (): DriverLike })()
  // Load the current account's config + on/off into the driver.
  // Only called while the driver holds no client (startup, account switch),
  // so it never starts a loop by itself.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  let link: TrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null

  const accounts = (): TrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TrState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    config: store.getConfig(currentId()),
    guilds: driver.listGuilds(),
    repliedCount: actFor(currentId()).count,
    logs: actFor(currentId()).logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(TR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('replied', (r) => {
    const a = actFor(currentId())
    a.count += 1
    a.logs = [{ guild: r.guild, channel: r.channel, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
    flog.info(`ticket répondu : ${r.guild} #${r.channel}`)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'ticketreply',
    nameKey: 'mod.ticketreply.name',
    getActivity: () => ({ count: actFor(currentId()).count, labelKey: 'sbact.replied' }),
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
  ipcMain.handle(TR.getState, (): TrState => state())
  ipcMain.handle(TR.setAccount, (_e, id: string | null): TrState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(TR.connect, async (): Promise<TrState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(TR.disconnect, (): TrState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(TR.setEnabled, (_e, on: boolean): TrState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(TR.setConfig, (_e, patch: Partial<TrConfig>): TrState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(TR.clearLog, (): TrState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    push()
    return state()
  })

  flog.info('module Ticket Replier prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TR.getState)
    ipcMain.removeHandler(TR.setAccount)
    ipcMain.removeHandler(TR.connect)
    ipcMain.removeHandler(TR.disconnect)
    ipcMain.removeHandler(TR.setEnabled)
    ipcMain.removeHandler(TR.setConfig)
    ipcMain.removeHandler(TR.clearLog)
  }
}
