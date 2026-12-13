import { BrowserWindow, ipcMain } from 'electron'
import { UAT, type UatAccountRef, type UatConfig, type UatEvent, type UatLink, type UatState } from '@shared/useractivity'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import UserActivityDriver from './watch.js'

const flog = moduleLog('useractivity')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: UatConfig = {
  webhookUrl: '',
  targets: [],
  excludeServers: [],
  trackMessages: true,
  trackEdits: true,
  trackDeletes: true,
  trackReactions: false,
  trackVoice: true
}

function cleanIdList(arr: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(arr)) {
    for (const raw of arr) {
      const id = String(raw ?? '').replace(/[<@!#&>]/g, '').trim()
      if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
    }
  }
  return out.slice(0, 200)
}

function sanitize(c: UatConfig): UatConfig {
  return {
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    targets: cleanIdList(c.targets),
    excludeServers: cleanIdList(c.excludeServers),
    trackMessages: c.trackMessages !== false,
    trackEdits: c.trackEdits !== false,
    trackDeletes: c.trackDeletes !== false,
    trackReactions: c.trackReactions === true,
    trackVoice: c.trackVoice !== false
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
  setConfig(patch: Partial<UatConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'activity', cb: (e: UatEvent) => void): void
}

export function setupUserActivity(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + activity feed (hub rework, Option B).
  const store = createPerAccountStore<UatConfig>({
    module: 'useractivity',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const feed = new Map<string, UatEvent[]>()
  const eventsFor = (id: string | null): UatEvent[] => {
    if (!id) return []
    let e = feed.get(id)
    if (!e) {
      e = []
      feed.set(id, e)
    }
    return e
  }

  const driver = new (UserActivityDriver as unknown as { new (): DriverLike })()

  let link: UatLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: UatState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): UatAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): UatState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), events: eventsFor(id), logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(UAT.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('activity', (e) => {
    const id = currentId()
    if (id) feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
    push()
  })

  const consumer = makeConsumer({
    id: 'useractivity',
    nameKey: 'mod.useractivity.name',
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
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(UAT.getState, (): UatState => state())
  ipcMain.handle(UAT.setAccount, (_e, id: string | null): UatState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(UAT.setConfig, (_e, patch: Partial<UatConfig>): UatState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(UAT.connect, async (): Promise<UatState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(UAT.disconnect, (): UatState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(UAT.addTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(UAT.removeTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(UAT.test, async () => driver.test())
  ipcMain.handle(UAT.clearFeed, (): UatState => {
    const id = currentId()
    if (id) feed.set(id, [])
    return state()
  })
  ipcMain.handle(UAT.clearLog, (): UatState => {
    logs = []
    return state()
  })

  flog.info('module User Activity Tracker prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(UAT.getState)
    ipcMain.removeHandler(UAT.setAccount)
    ipcMain.removeHandler(UAT.setConfig)
    ipcMain.removeHandler(UAT.connect)
    ipcMain.removeHandler(UAT.disconnect)
    ipcMain.removeHandler(UAT.addTarget)
    ipcMain.removeHandler(UAT.removeTarget)
    ipcMain.removeHandler(UAT.test)
    ipcMain.removeHandler(UAT.clearFeed)
    ipcMain.removeHandler(UAT.clearLog)
  }
}
