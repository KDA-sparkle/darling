import { BrowserWindow, ipcMain } from 'electron'
import { DL, type DlAccountRef, type DlConfig, type DlLink, type DlState } from '@shared/dmlogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import DmLoggerDriver from './log.js'

const flog = moduleLog('dmlogger')
const MAX_LOGS = 60

const DEFAULT_CONFIG: DlConfig = {
  webhookUrl: '',
  logReceived: true,
  logDeleted: true,
  logEdited: true,
  logSelf: false
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<DlConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupDmLogger(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework). Phase 3: each account logs DMs at the same
  // time, with its own settings, counter and log.
  const store = createPerAccountStore<DlConfig>({
    module: 'dmlogger',
    defaults: { ...DEFAULT_CONFIG }
  })

  // Counters + logs, kept per account in memory (reset on restart).
  const counts = new Map<string, number>()
  const logsByAcct = new Map<string, DlState['logs']>()
  const logsFor = (id: string | null): DlState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): DlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DlState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as DlLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      logged: id ? (counts.get(id) ?? 0) : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(DL.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (DmLoggerDriver as unknown as { new (): DriverLike })()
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

  const multi = makeMultiConsumer<DlConfig>({
    id: 'dmlogger',
    nameKey: 'mod.dmlogger.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: counts.get(id) ?? 0, labelKey: 'sbact.logged' })
  })

  void multi.resumeSaved()

  ipcMain.handle(DL.getState, (): DlState => state())
  ipcMain.handle(DL.setAccount, (_e, id: string | null): DlState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(DL.setConfig, (_e, patch: Partial<DlConfig>): DlState => {
    store.patchConfig(currentId(), patch || {})
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) d.setConfig(store.getConfig(currentId()))
    return state()
  })
  ipcMain.handle(DL.connect, async (): Promise<DlState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(DL.disconnect, (): DlState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(DL.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (DmLoggerDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(DL.clearLog, (): DlState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module DM Logger prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DL.getState)
    ipcMain.removeHandler(DL.setAccount)
    ipcMain.removeHandler(DL.setConfig)
    ipcMain.removeHandler(DL.connect)
    ipcMain.removeHandler(DL.disconnect)
    ipcMain.removeHandler(DL.test)
    ipcMain.removeHandler(DL.clearLog)
  }
}
