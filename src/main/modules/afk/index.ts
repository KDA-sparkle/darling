import { BrowserWindow, ipcMain } from 'electron'
import { AFK, AFK_DEFAULT_CONFIG, type AfkAccountRef, type AfkConfig, type AfkLink, type AfkLog, type AfkState } from '@shared/afk'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import AfkDriver from './afk.js'

const flog = moduleLog('afk')
const MAX_LOGS = 80

interface StatusEvent {
  link: AfkLink
  tag: string | null
  error: string | null
}
interface ReplyEvent {
  author: string
  content: string
  replied: boolean
  at: number
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AfkConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'reply', cb: (r: ReplyEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

interface Activity {
  repliedCount: number
  logs: AfkLog[]
}

export function setupAfk(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own AFK settings and reply history.
  const store = createPerAccountStore<AfkConfig>({
    module: 'afk',
    defaults: { ...AFK_DEFAULT_CONFIG }
  })

  // Reply activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { repliedCount: 0, logs: [] }
    let a = activity.get(id)
    if (!a) {
      a = { repliedCount: 0, logs: [] }
      activity.set(id, a)
    }
    return a
  }

  const driver = new (AfkDriver as unknown as { new (): DriverLike })()

  let link: AfkLink = 'offline'
  let tag: string | null = null
  let error: string | null = null

  const currentId = (): string | null => store.getCurrentAccountId()

  // Push the current account's config + enabled into the driver. Only called
  // while the driver holds no client (startup, account switch), so setEnabled
  // never touches the presence here.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  const accounts = (): AfkAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AfkState => {
    const id = currentId()
    const a = actFor(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      repliedCount: a.repliedCount,
      logs: a.logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(AFK.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('reply', (r) => {
    const a = actFor(currentId())
    if (r.replied) a.repliedCount += 1
    a.logs = [{ author: r.author, content: r.content, replied: r.replied, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'afk',
    nameKey: 'mod.afk.name',
    getActivity: () => ({ count: actFor(currentId()).repliedCount, labelKey: 'sbact.replied' }),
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
    // Panel toggle on = connect AND start replying; off = stop + disconnect.
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AFK.getState, (): AfkState => state())
  ipcMain.handle(AFK.setAccount, (_e, id: string | null): AfkState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AFK.connect, async (): Promise<AfkState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(AFK.disconnect, (): AfkState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AFK.setEnabled, (_e, on: boolean): AfkState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(AFK.setConfig, (_e, patch: Partial<AfkConfig>): AfkState => {
    // Config only, as before: editing settings never re-applies the status.
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(AFK.clearLog, (): AfkState => {
    const a = actFor(currentId())
    a.logs = []
    a.repliedCount = 0
    return state()
  })

  flog.info('module AFK prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AFK.getState)
    ipcMain.removeHandler(AFK.setAccount)
    ipcMain.removeHandler(AFK.connect)
    ipcMain.removeHandler(AFK.disconnect)
    ipcMain.removeHandler(AFK.setEnabled)
    ipcMain.removeHandler(AFK.setConfig)
    ipcMain.removeHandler(AFK.clearLog)
  }
}
