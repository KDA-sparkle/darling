import { BrowserWindow, ipcMain } from 'electron'
import { MW, MW_DEFAULT_CONFIG, MW_MAX_CAP, type MwAccountRef, type MwConfig, type MwLink, type MwLog, type MwProgress, type MwState } from '@shared/msgwiper'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import MsgWiperDriver from './msgwiper.js'

const flog = moduleLog('msgwiper')
const MAX_LOGS = 80

interface StatusEvent {
  link: MwLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: MwConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: MwLog) => void): void
  on(event: 'progress', cb: (p: MwProgress) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function cleanIds(arr: unknown): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const raw of arr) {
    const s = String(raw ?? '').replace(/\D/g, '')
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 200)
}

function cleanDate(s: unknown): string {
  const v = String(s ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''
}

function sanitizeConfig(c: MwConfig): MwConfig {
  const next = { ...c }
  next.targetId = String(c.targetId ?? '').replace(/\D/g, '')
  next.whitelist = cleanIds(c.whitelist)
  next.beforeDate = cleanDate(c.beforeDate)
  next.afterDate = cleanDate(c.afterDate)
  if (next.scope !== 'channel' && next.scope !== 'server' && next.scope !== 'dms') next.scope = 'channel'
  next.maxDeletes = Math.max(1, Math.min(MW_MAX_CAP, Number(next.maxDeletes) || 1))
  return next
}

export function setupMsgWiper(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<MwConfig>({
    module: 'msgwiper',
    defaults: { ...MW_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  const driver = new (MsgWiperDriver as unknown as { new (): DriverLike })()
  // Push the current account's config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  let link: MwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let progress: MwProgress = { running: false, scanned: 0, deleted: 0, failed: 0, channelsDone: 0, channelsTotal: 0 }
  let logs: MwLog[] = []

  const accounts = (): MwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): MwState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    config: store.getConfig(currentId()),
    progress,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(MW.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('progress', (p) => {
    progress = p
    push()
  })
  driver.on('running', (r) => {
    progress = { ...progress, running: r }
    push()
  })
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'msgwiper',
    nameKey: 'mod.msgwiper.name',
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
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(MW.getState, (): MwState => state())
  ipcMain.handle(MW.setAccount, (_e, id: string | null): MwState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(MW.connect, async (): Promise<MwState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(MW.disconnect, (): MwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(MW.setConfig, (_e, patch: Partial<MwConfig>): MwState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    push()
    return state()
  })
  ipcMain.handle(MW.run, async (): Promise<MwState> => {
    void driver.run()
    return state()
  })
  ipcMain.handle(MW.stop, (): MwState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(MW.clearLog, (): MwState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Message Wiper prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(MW.getState)
    ipcMain.removeHandler(MW.setAccount)
    ipcMain.removeHandler(MW.connect)
    ipcMain.removeHandler(MW.disconnect)
    ipcMain.removeHandler(MW.setConfig)
    ipcMain.removeHandler(MW.run)
    ipcMain.removeHandler(MW.stop)
    ipcMain.removeHandler(MW.clearLog)
  }
}
