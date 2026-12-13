import { BrowserWindow, ipcMain } from 'electron'
import { SAV, type SavAccountRef, type SavConfig, type SavEvent, type SavGuild, type SavLink, type SavState } from '@shared/serveractivity'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import ServerActivityDriver from './watch.js'

const flog = moduleLog('serveractivity')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: SavConfig = {
  serverId: '',
  webhookUrl: '',
  trackJoins: true,
  trackLeaves: true,
  trackBans: true,
  trackMessages: false,
  trackChannels: true,
  trackRoles: true
}

function sanitize(c: SavConfig): SavConfig {
  const sid = String(c.serverId ?? '').replace(/\D/g, '')
  return {
    serverId: /^\d{5,25}$/.test(sid) ? sid : '',
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    trackJoins: c.trackJoins !== false,
    trackLeaves: c.trackLeaves !== false,
    trackBans: c.trackBans !== false,
    trackMessages: c.trackMessages === true,
    trackChannels: c.trackChannels !== false,
    trackRoles: c.trackRoles !== false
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
  setConfig(patch: Partial<SavConfig>): void
  listGuilds(): SavGuild[]
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: SavGuild[]) => void): void
  on(event: 'activity', cb: (e: SavEvent) => void): void
}

export function setupServerActivity(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + activity feed (hub rework, Option B).
  const store = createPerAccountStore<SavConfig>({
    module: 'serveractivity',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const feed = new Map<string, SavEvent[]>()
  const eventsFor = (id: string | null): SavEvent[] => {
    if (!id) return []
    let e = feed.get(id)
    if (!e) {
      e = []
      feed.set(id, e)
    }
    return e
  }

  const driver = new (ServerActivityDriver as unknown as { new (): DriverLike })()

  let link: SavLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: SavGuild[] = []
  let logs: SavState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): SavAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): SavState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), guilds, config: store.getConfig(id), events: eventsFor(id), logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SAV.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('activity', (e) => {
    const id = currentId()
    if (id) feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
    push()
  })

  const consumer = makeConsumer({
    id: 'serveractivity',
    nameKey: 'mod.serveractivity.name',
    getActivity: () => ({ count: eventsFor(currentId()).length, labelKey: 'sbact.events' }),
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
      if (l !== 'online') guilds = []
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(SAV.getState, (): SavState => state())
  ipcMain.handle(SAV.setAccount, (_e, id: string | null): SavState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SAV.setConfig, (_e, patch: Partial<SavConfig>): SavState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(SAV.connect, async (): Promise<SavState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(SAV.disconnect, (): SavState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SAV.refresh, (): SavState => {
    guilds = driver.listGuilds()
    return state()
  })
  ipcMain.handle(SAV.test, async () => driver.test())
  ipcMain.handle(SAV.clearFeed, (): SavState => {
    const id = currentId()
    if (id) feed.set(id, [])
    return state()
  })
  ipcMain.handle(SAV.clearLog, (): SavState => {
    logs = []
    return state()
  })

  flog.info('module Server Activity Viewer prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(SAV.getState)
    ipcMain.removeHandler(SAV.setAccount)
    ipcMain.removeHandler(SAV.setConfig)
    ipcMain.removeHandler(SAV.connect)
    ipcMain.removeHandler(SAV.disconnect)
    ipcMain.removeHandler(SAV.refresh)
    ipcMain.removeHandler(SAV.test)
    ipcMain.removeHandler(SAV.clearFeed)
    ipcMain.removeHandler(SAV.clearLog)
  }
}
