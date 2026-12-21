import { BrowserWindow, ipcMain } from 'electron'
import { SAV, type SavAccountRef, type SavConfig, type SavEvent, type SavGuild, type SavLink, type SavState } from '@shared/serveractivity'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // Per account, in memory (reset on restart): activity feed, logs, guild list.
  const feed = new Map<string, SavEvent[]>()
  const eventsFor = (id: string | null): SavEvent[] => (id ? feed.get(id) ?? [] : [])
  const logsByAcct = new Map<string, SavState['logs']>()
  const logsFor = (id: string | null): SavState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])
  const guildsByAcct = new Map<string, SavGuild[]>()
  const guildsFor = (id: string | null): SavGuild[] => (id ? guildsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): SavAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SavState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as SavLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: guildsFor(id),
      config: store.getConfig(id),
      events: eventsFor(id),
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(SAV.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (ServerActivityDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('guilds', (g) => {
      guildsByAcct.set(id, g)
      sendIfSelected(id)
    })
    driver.on('activity', (e) => {
      feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<SavConfig>({
    id: 'serveractivity',
    nameKey: 'mod.serveractivity.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onActiveChange: (id, _driver, on) => {
      if (!on) guildsByAcct.set(id, [])
    },
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') guildsByAcct.set(id, [])
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: eventsFor(id).length, labelKey: 'sbact.events' })
  })

  void multi.resumeSaved()

  ipcMain.handle(SAV.getState, (): SavState => state())
  ipcMain.handle(SAV.setAccount, (_e, id: string | null): SavState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(SAV.setConfig, (_e, patch: Partial<SavConfig>): SavState => {
    store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(store.getConfig(currentId()))
    return state()
  })
  ipcMain.handle(SAV.connect, async (): Promise<SavState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(SAV.disconnect, (): SavState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(SAV.refresh, (): SavState => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (d && id) guildsByAcct.set(id, d.listGuilds())
    return state()
  })
  ipcMain.handle(SAV.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (ServerActivityDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(SAV.clearFeed, (): SavState => {
    const id = currentId()
    if (id) feed.set(id, [])
    send()
    return state()
  })
  ipcMain.handle(SAV.clearLog, (): SavState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Server Activity Viewer prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('serveractivity', {
    fields: [
      { kind: 'text', key: 'serverId', label: 'ID du serveur', labelEn: 'Server ID', max: 25, placeholder: '123456789012345678' },
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 300, placeholder: 'https://discord.com/api/webhooks/...' },
      { kind: 'toggle', key: 'trackJoins', label: 'Arrivées', labelEn: 'Joins' },
      { kind: 'toggle', key: 'trackLeaves', label: 'Départs', labelEn: 'Leaves' },
      { kind: 'toggle', key: 'trackBans', label: 'Bannissements', labelEn: 'Bans' },
      { kind: 'toggle', key: 'trackMessages', label: 'Messages', labelEn: 'Messages' },
      { kind: 'toggle', key: 'trackChannels', label: 'Salons', labelEn: 'Channels' },
      { kind: 'toggle', key: 'trackRoles', label: 'Rôles', labelEn: 'Roles' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<SavConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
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
