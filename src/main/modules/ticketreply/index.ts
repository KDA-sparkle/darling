import { BrowserWindow, ipcMain } from 'electron'
import { TR, TR_DEFAULT_CONFIG, type TrAccountRef, type TrConfig, type TrLink, type TrLog, type TrState } from '@shared/ticketreply'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import { cleanIdList } from '../../selfbot/idList'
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

  const accounts = (): TrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TrState => {
    const id = currentId()
    const st = multi.statusFor(id)
    const a = actFor(id)
    return {
      link: st.link as TrLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: id ? multi.isActiveFor(id) : false,
      config: store.getConfig(id),
      guilds: (multi.driverFor(id) as DriverLike | null)?.listGuilds() ?? [],
      repliedCount: a.count,
      logs: a.logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(TR.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (TicketReplyDriver as unknown as { new (): DriverLike })()
    driver.on('replied', (r) => {
      const a = actFor(id)
      a.count += 1
      a.logs = [{ guild: r.guild, channel: r.channel, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
      flog.info(`ticket répondu : ${r.guild} #${r.channel}`)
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

  const multi = makeMultiConsumer<TrConfig>({
    id: 'ticketreply',
    nameKey: 'mod.ticketreply.name',
    store,
    createDriver,
    // Connecting starts auto-replying: load config and arm it.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig(store.getConfig(id))
      ;(driver as DriverLike).setEnabled(true)
    },
    getActivity: (id) => ({ count: actFor(id).count, labelKey: 'sbact.replied' }),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(TR.getState, (): TrState => state())
  ipcMain.handle(TR.setAccount, (_e, id: string | null): TrState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(TR.connect, async (): Promise<TrState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(TR.disconnect, (): TrState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(TR.setEnabled, async (_e, on: boolean): Promise<TrState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(TR.setConfig, (_e, patch: Partial<TrConfig>): TrState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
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

  flog.info('module Ticket Replier prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('ticketreply', {
    fields: [
      { kind: 'text', key: 'message', label: 'Message posté dans le ticket', labelEn: 'Message posted in the ticket', max: 2000, multiline: true },
      { kind: 'text', key: 'nameContains', label: 'Le nom du salon contient (vide = tous)', labelEn: 'Channel name contains (empty = any)', max: 100 },
      { kind: 'text', key: 'parentId', label: 'ID de la catégorie (vide = toutes)', labelEn: 'Category ID (empty = any)', max: 25, placeholder: '123456789012345678' },
      { kind: 'number', key: 'typingSeconds', label: 'Temps d’écriture (s)', labelEn: 'Typing time (s)', min: 0, max: 30, step: 1 },
      { kind: 'list', key: 'servers', label: 'Serveurs surveillés (IDs)', labelEn: 'Watched servers (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID du serveur' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: Array.isArray(value) ? cleanIdList(value) : value } as Partial<TrConfig>)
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
    ipcMain.removeHandler(TR.getState)
    ipcMain.removeHandler(TR.setAccount)
    ipcMain.removeHandler(TR.connect)
    ipcMain.removeHandler(TR.disconnect)
    ipcMain.removeHandler(TR.setEnabled)
    ipcMain.removeHandler(TR.setConfig)
    ipcMain.removeHandler(TR.clearLog)
  }
}
