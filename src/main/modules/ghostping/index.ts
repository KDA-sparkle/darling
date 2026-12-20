import { BrowserWindow, ipcMain } from 'electron'
import { GP, type GpAccountRef, type GpConfig, type GpLink, type GpState } from '@shared/ghostping'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import GhostPingDriver from './ghost.js'

const flog = moduleLog('ghostping')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GpConfig = {
  webhookUrl: '',
  directMentions: true,
  roleMentions: true,
  everyoneMentions: false,
  deletedDms: true,
  mentionMe: true
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<GpConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupGhostPing(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework). Phase 3: each account logs ghost pings at
  // the same time, with its own settings, counter and log.
  const store = createPerAccountStore<GpConfig>({
    module: 'ghostping',
    defaults: { ...DEFAULT_CONFIG }
  })

  // Counters + logs, kept per account in memory (reset on restart).
  const counts = new Map<string, number>()
  const logsByAcct = new Map<string, GpState['logs']>()
  const logsFor = (id: string | null): GpState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): GpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GpState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as GpLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      caught: id ? (counts.get(id) ?? 0) : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(GP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (GhostPingDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ ...l }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('count', () => {
      counts.set(id, (counts.get(id) ?? 0) + 1)
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<GpConfig>({
    id: 'ghostping',
    nameKey: 'mod.ghostping.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: counts.get(id) ?? 0, labelKey: 'sbact.ghostpings' })
  })

  void multi.resumeSaved()

  ipcMain.handle(GP.getState, (): GpState => state())
  ipcMain.handle(GP.setAccount, (_e, id: string | null): GpState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(GP.setConfig, (_e, patch: Partial<GpConfig>): GpState => {
    store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(store.getConfig(currentId()))
    return state()
  })
  ipcMain.handle(GP.connect, async (): Promise<GpState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(GP.disconnect, (): GpState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(GP.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (GhostPingDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(GP.clearLog, (): GpState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Ghost Ping Logger prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('ghostping', {
    fields: () => [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 200 },
      { kind: 'toggle', key: 'directMentions', label: 'Mentions directes', labelEn: 'Direct mentions' },
      { kind: 'toggle', key: 'roleMentions', label: 'Mentions de rôle', labelEn: 'Role mentions' },
      { kind: 'toggle', key: 'everyoneMentions', label: 'Mentions @everyone / @here', labelEn: '@everyone / @here mentions' },
      { kind: 'toggle', key: 'deletedDms', label: 'MP supprimés', labelEn: 'Deleted DMs' },
      { kind: 'toggle', key: 'mentionMe', label: 'Me mentionner dans le webhook', labelEn: 'Mention me in the webhook' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { webhookUrl: c.webhookUrl, directMentions: c.directMentions, roleMentions: c.roleMentions, everyoneMentions: c.everyoneMentions, deletedDms: c.deletedDms, mentionMe: c.mentionMe }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<GpConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('ghostping')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GP.getState)
    ipcMain.removeHandler(GP.setAccount)
    ipcMain.removeHandler(GP.setConfig)
    ipcMain.removeHandler(GP.connect)
    ipcMain.removeHandler(GP.disconnect)
    ipcMain.removeHandler(GP.test)
    ipcMain.removeHandler(GP.clearLog)
  }
}
