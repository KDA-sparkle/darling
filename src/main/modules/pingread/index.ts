import { BrowserWindow, ipcMain } from 'electron'
import { PA, PA_DEFAULT_CONFIG, type PaAccountRef, type PaConfig, type PaLink, type PaLog, type PaState } from '@shared/pingread'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import { cleanIdList } from '../../selfbot/idList'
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

  const accounts = (): PaAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PaState => {
    const st = multi.statusFor(currentId())
    return {
      link: st.link as PaLink,
      tag: st.tag,
      error: st.error,
      accountId: currentId(),
      accounts: accounts(),
      enabled: store.getEnabled(currentId()),
      config: store.getConfig(currentId()),
      readCount: actFor(currentId()).count,
      logs: actFor(currentId()).logs
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(PA.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (PingReadDriver as unknown as { new (): DriverLike })()
    driver.on('read', (r) => {
      const a = actFor(id)
      a.count += 1
      a.logs = [
        { guild: r.guild, author: r.author, at: r.at, guildId: r.guildId, channelId: r.channelId, messageId: r.messageId },
        ...a.logs
      ].slice(0, MAX_LOGS)
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('log', (l) => {
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
    })
    return driver
  }

  const multi = makeMultiConsumer<PaConfig>({
    id: 'pingread',
    nameKey: 'mod.pingread.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: actFor(id).count, labelKey: 'sbact.read' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PA.getState, (): PaState => state())
  ipcMain.handle(PA.setAccount, (_e, id: string | null): PaState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(PA.connect, async (): Promise<PaState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(PA.disconnect, (): PaState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(PA.setEnabled, async (_e, on: boolean): Promise<PaState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(PA.setConfig, (_e, patch: Partial<PaConfig>): PaState => {
    const next = store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(next)
    send()
    return state()
  })
  ipcMain.handle(PA.clearLog, (): PaState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    send()
    return state()
  })

  flog.info('module Ping Auto Read prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('pingread', {
    fields: [
      { kind: 'toggle', key: 'includeEveryone', label: 'Inclure @everyone et @here', labelEn: 'Include @everyone and @here' },
      { kind: 'toggle', key: 'all', label: 'Partout (ignore les listes)', labelEn: 'Everywhere (ignores the lists)' },
      { kind: 'list', key: 'servers', label: 'Serveurs suivis (IDs)', labelEn: 'Watched servers (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du serveur' },
      { kind: 'list', key: 'channels', label: 'Salons suivis (IDs)', labelEn: 'Watched channels (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du salon' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: Array.isArray(value) ? cleanIdList(value) : value } as Partial<PaConfig>)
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
    ipcMain.removeHandler(PA.getState)
    ipcMain.removeHandler(PA.setAccount)
    ipcMain.removeHandler(PA.connect)
    ipcMain.removeHandler(PA.disconnect)
    ipcMain.removeHandler(PA.setEnabled)
    ipcMain.removeHandler(PA.setConfig)
    ipcMain.removeHandler(PA.clearLog)
  }
}
