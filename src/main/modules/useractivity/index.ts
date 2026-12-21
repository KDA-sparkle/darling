import { BrowserWindow, ipcMain } from 'electron'
import { UAT, type UatAccountRef, type UatConfig, type UatEvent, type UatLink, type UatState } from '@shared/useractivity'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // Per account, in memory (reset on restart): activity feed + logs.
  const feed = new Map<string, UatEvent[]>()
  const eventsFor = (id: string | null): UatEvent[] => (id ? feed.get(id) ?? [] : [])
  const logsByAcct = new Map<string, UatState['logs']>()
  const logsFor = (id: string | null): UatState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): UatAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UatState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as UatLink,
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
    getWindow()?.webContents.send(UAT.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (UserActivityDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('activity', (e) => {
      feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<UatConfig>({
    id: 'useractivity',
    nameKey: 'mod.useractivity.name',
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

  ipcMain.handle(UAT.getState, (): UatState => state())
  ipcMain.handle(UAT.setAccount, (_e, id: string | null): UatState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(UAT.setConfig, (_e, patch: Partial<UatConfig>): UatState => {
    store.patchConfig(currentId(), patch || {})
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(UAT.connect, async (): Promise<UatState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(UAT.disconnect, (): UatState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(UAT.addTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyLive(currentId())
    }
    return state()
  })
  ipcMain.handle(UAT.removeTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(UAT.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (UserActivityDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(UAT.clearFeed, (): UatState => {
    const id = currentId()
    if (id) feed.set(id, [])
    send()
    return state()
  })
  ipcMain.handle(UAT.clearLog, (): UatState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module User Activity Tracker prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('useractivity', {
    fields: [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 300, placeholder: 'https://discord.com/api/webhooks/...' },
      { kind: 'toggle', key: 'trackMessages', label: 'Messages', labelEn: 'Messages' },
      { kind: 'toggle', key: 'trackEdits', label: 'Modifications', labelEn: 'Edits' },
      { kind: 'toggle', key: 'trackDeletes', label: 'Suppressions', labelEn: 'Deletions' },
      { kind: 'toggle', key: 'trackReactions', label: 'Réactions', labelEn: 'Reactions' },
      { kind: 'toggle', key: 'trackVoice', label: 'Vocal', labelEn: 'Voice' },
      { kind: 'list', key: 'targets', label: 'Membres suivis (IDs)', labelEn: 'Tracked members (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID utilisateur' },
      { kind: 'list', key: 'excludeServers', label: 'Serveurs ignorés (IDs)', labelEn: 'Ignored servers (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du serveur' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<UatConfig>)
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
