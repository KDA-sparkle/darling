import { BrowserWindow, ipcMain } from 'electron'
import { GP, type GpAccountRef, type GpConfig, type GpLink, type GpState } from '@shared/ghostping'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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
  // Per-account config (hub rework, Option B): each account keeps its own
  // Ghost Ping Logger settings (webhook included) and its own counter.
  const store = createPerAccountStore<GpConfig>({
    module: 'ghostping',
    defaults: { ...DEFAULT_CONFIG }
  })

  // Counters, kept per account in memory (reset on restart).
  const counts = new Map<string, number>()

  const driver = new (GhostPingDriver as unknown as { new (): DriverLike })()

  let link: GpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: GpState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()

  // Push the current account's full config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const accounts = (): GpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GpState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      caught: id ? (counts.get(id) ?? 0) : 0,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(GP.event, state())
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

  // Shared connection through the hub (one login per account for all features).
  const consumer = makeConsumer({
    id: 'ghostping',
    nameKey: 'mod.ghostping.name',
    getActivity: () => ({ count: counts.get(currentId() ?? '') ?? 0, labelKey: 'sbact.ghostpings' }),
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

  ipcMain.handle(GP.getState, (): GpState => state())
  ipcMain.handle(GP.setAccount, (_e, id: string | null): GpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GP.setConfig, (_e, patch: Partial<GpConfig>): GpState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(GP.connect, async (): Promise<GpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(GP.disconnect, (): GpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(GP.test, async () => {
    return driver.test()
  })
  ipcMain.handle(GP.clearLog, (): GpState => {
    logs = []
    return state()
  })

  flog.info('module Ghost Ping Logger prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
