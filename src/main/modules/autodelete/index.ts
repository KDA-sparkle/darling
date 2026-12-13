import { BrowserWindow, ipcMain } from 'electron'
import {
  AD,
  AD_DEFAULT_CONFIG,
  type AdAccountRef,
  type AdConfig,
  type AdLink,
  type AdLog,
  type AdState
} from '@shared/autodelete'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import AutoDeleteDriver from './autodelete.js'

const flog = moduleLog('autodelete')
const MAX_LOGS = 80

interface StatusEvent {
  link: AdLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DeletedEvent {
  channelId: string
  preview: string
  seconds: number
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AdConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'deleted', cb: (d: DeletedEvent) => void): void
  on(event: 'pending', cb: (n: number) => void): void
}

interface Activity {
  count: number
  logs: AdLog[]
}

export function setupAutoDelete(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // auto-delete settings and its own deletion history.
  const store = createPerAccountStore<AdConfig>({
    module: 'autodelete',
    defaults: { ...AD_DEFAULT_CONFIG }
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

  const driver = new (AutoDeleteDriver as unknown as { new (): DriverLike })()
  // Load the current account's config + on/off into the driver.
  // Only called while the driver holds no client (startup, account switch),
  // so it never starts a loop by itself.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  let link: AdLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let pending = 0

  const accounts = (): AdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AdState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    config: store.getConfig(currentId()),
    deletedCount: actFor(currentId()).count,
    pending,
    logs: actFor(currentId()).logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(AD.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('deleted', (d) => {
    const a = actFor(currentId())
    a.count += 1
    a.logs = [{ channelId: d.channelId, preview: d.preview, seconds: d.seconds, at: d.at }, ...a.logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('pending', (n) => {
    pending = n
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'autodelete',
    nameKey: 'mod.autodelete.name',
    getActivity: () => ({ count: actFor(currentId()).count, labelKey: 'sbact.deleted' }),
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
    // Panel toggle on = start deleting your messages; off = stop.
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AD.getState, (): AdState => state())
  ipcMain.handle(AD.setAccount, (_e, id: string | null): AdState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AD.connect, async (): Promise<AdState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(AD.disconnect, (): AdState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AD.setEnabled, (_e, on: boolean): AdState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(AD.setConfig, (_e, patch: Partial<AdConfig>): AdState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(AD.clearLog, (): AdState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    return state()
  })

  flog.info('module Auto Delete prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AD.getState)
    ipcMain.removeHandler(AD.setAccount)
    ipcMain.removeHandler(AD.connect)
    ipcMain.removeHandler(AD.disconnect)
    ipcMain.removeHandler(AD.setEnabled)
    ipcMain.removeHandler(AD.setConfig)
    ipcMain.removeHandler(AD.clearLog)
  }
}
