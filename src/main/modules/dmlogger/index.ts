import { BrowserWindow, ipcMain } from 'electron'
import { DL, type DlAccountRef, type DlConfig, type DlLink, type DlState } from '@shared/dmlogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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
  // Per-account config (hub rework, Option B): each account keeps its own
  // DM Logger settings (webhook included) and its own counter.
  const store = createPerAccountStore<DlConfig>({
    module: 'dmlogger',
    defaults: { ...DEFAULT_CONFIG }
  })

  // Counters, kept per account in memory (reset on restart).
  const counts = new Map<string, number>()

  const driver = new (DmLoggerDriver as unknown as { new (): DriverLike })()

  let link: DlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: DlState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()

  // Push the current account's full config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const accounts = (): DlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DlState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      logged: id ? (counts.get(id) ?? 0) : 0,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(DL.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ ...l }, ...logs].slice(0, MAX_LOGS) // keeps the message link ids sent by the driver
    push()
  })
  driver.on('count', () => {
    const id = currentId()
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
    push()
  })

  const consumer = makeConsumer({
    id: 'dmlogger',
    nameKey: 'mod.dmlogger.name',
    getActivity: () => ({ count: counts.get(currentId() ?? '') ?? 0, labelKey: 'sbact.logged' }),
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
    // No driver-side on/off here: just remember, per account, that the hub
    // switched this script on or off.
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
    }
  })

  ipcMain.handle(DL.getState, (): DlState => state())
  ipcMain.handle(DL.setAccount, (_e, id: string | null): DlState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(DL.setConfig, (_e, patch: Partial<DlConfig>): DlState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(DL.connect, async (): Promise<DlState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(DL.disconnect, (): DlState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(DL.test, async () => {
    return driver.test()
  })
  ipcMain.handle(DL.clearLog, (): DlState => {
    logs = []
    return state()
  })

  flog.info('module DM Logger prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
