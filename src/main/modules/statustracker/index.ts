import { BrowserWindow, ipcMain } from 'electron'
import { ST, type StAccountRef, type StConfig, type StEvent, type StLink, type StState } from '@shared/statustracker'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import StatusTrackerDriver from './track.js'

const flog = moduleLog('statustracker')
const MAX_LOGS = 60
const MAX_EVENTS = 50

const DEFAULT_CONFIG: StConfig = { webhookUrl: '', targets: [], trackActivities: true, verbose: false }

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
    trackActivities: c.trackActivities !== false,
    verbose: c.verbose === true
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

  // Per account, in memory (reset on restart): event feed + logs.
  const feed = new Map<string, StEvent[]>()
  const eventsFor = (id: string | null): StEvent[] => (id ? feed.get(id) ?? [] : [])
  const logsByAcct = new Map<string, StState['logs']>()
  const logsFor = (id: string | null): StState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): StAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): StState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as StLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      events: eventsFor(id),
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(ST.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (StatusTrackerDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('event', (e) => {
      feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<StConfig>({
    id: 'statustracker',
    nameKey: 'mod.statustracker.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: eventsFor(id).length, labelKey: 'sbact.events' })
  })

  void multi.resumeSaved()

  const applyLive = (id: string | null): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(store.getConfig(id))
  }

  ipcMain.handle(ST.getState, (): StState => state())
  ipcMain.handle(ST.setAccount, (_e, id: string | null): StState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(ST.setConfig, (_e, patch: Partial<StConfig>): StState => {
    store.patchConfig(currentId(), patch || {})
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(ST.connect, async (): Promise<StState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(ST.disconnect, (): StState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(ST.addTarget, (_e, userId: string): StState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyLive(currentId())
    }
    return state()
  })
  ipcMain.handle(ST.removeTarget, (_e, userId: string): StState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(ST.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (StatusTrackerDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(ST.clearLog, (): StState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Status Tracker prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('statustracker', {
    fields: [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 300, placeholder: 'https://discord.com/api/webhooks/...' },
      { kind: 'toggle', key: 'trackActivities', label: 'Suivre aussi les activités', labelEn: 'Also track activities' },
      { kind: 'toggle', key: 'verbose', label: 'Journal de diagnostic', labelEn: 'Diagnostic log', hint: 'Explique pourquoi chaque présence est gardée ou ignorée', hintEn: 'Explains why each presence is kept or skipped' },
      { kind: 'list', key: 'targets', label: 'Membres suivis (IDs)', labelEn: 'Tracked members (IDs)', hint: 'ID utilisateur à suivre', hintEn: 'User ID to track', itemMax: 25, maxItems: 100, placeholder: 'ID utilisateur' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<StConfig>)
      applyLive(accountId)
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
    try {
      multi.dispose()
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
