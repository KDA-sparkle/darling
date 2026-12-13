import { BrowserWindow, ipcMain } from 'electron'
import { ST, type StAccountRef, type StConfig, type StEvent, type StLink, type StState } from '@shared/statustracker'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import StatusTrackerDriver from './track.js'

const flog = moduleLog('statustracker')
const MAX_LOGS = 60
const MAX_EVENTS = 50

const DEFAULT_CONFIG: StConfig = { webhookUrl: '', targets: [], trackActivities: true }

function cleanTargets(arr: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(arr)) {
    for (const raw of arr) {
      const id = String(raw ?? '').replace(/[<@!>]/g, '').trim()
      if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
    }
  }
  return out.slice(0, 200)
}

function sanitize(c: StConfig): StConfig {
  return {
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    targets: cleanTargets(c.targets),
    trackActivities: c.trackActivities !== false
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
  setConfig(patch: Partial<StConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'event', cb: (e: StEvent) => void): void
}

export function setupStatusTracker(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + event feed (hub rework, Option B).
  const store = createPerAccountStore<StConfig>({
    module: 'statustracker',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const feed = new Map<string, StEvent[]>()
  const eventsFor = (id: string | null): StEvent[] => {
    if (!id) return []
    let e = feed.get(id)
    if (!e) {
      e = []
      feed.set(id, e)
    }
    return e
  }

  const driver = new (StatusTrackerDriver as unknown as { new (): DriverLike })()

  let link: StLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: StState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): StAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): StState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), events: eventsFor(id), logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(ST.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('event', (e) => {
    const id = currentId()
    if (id) feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
    push()
  })

  const consumer = makeConsumer({
    id: 'statustracker',
    nameKey: 'mod.statustracker.name',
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

  ipcMain.handle(ST.getState, (): StState => state())
  ipcMain.handle(ST.setAccount, (_e, id: string | null): StState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(ST.setConfig, (_e, patch: Partial<StConfig>): StState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(ST.connect, async (): Promise<StState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(ST.disconnect, (): StState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(ST.addTarget, (_e, userId: string): StState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(ST.removeTarget, (_e, userId: string): StState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(ST.test, async () => driver.test())
  ipcMain.handle(ST.clearLog, (): StState => {
    logs = []
    return state()
  })

  flog.info('module Status Tracker prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(ST.getState)
    ipcMain.removeHandler(ST.setAccount)
    ipcMain.removeHandler(ST.setConfig)
    ipcMain.removeHandler(ST.connect)
    ipcMain.removeHandler(ST.disconnect)
    ipcMain.removeHandler(ST.addTarget)
    ipcMain.removeHandler(ST.removeTarget)
    ipcMain.removeHandler(ST.test)
    ipcMain.removeHandler(ST.clearLog)
  }
}
