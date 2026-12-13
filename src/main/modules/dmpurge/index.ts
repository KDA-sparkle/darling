import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DP, DP_DEFAULT_CONFIG, DP_MAX_AMOUNT, type DpAccountRef, type DpConfig, type DpLink, type DpLog, type DpProgress, type DpState } from '@shared/dmpurge'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import DmPurgeDriver from './dmpurge.js'

const flog = moduleLog('dmpurge')
const MAX_LOGS = 60

interface StatusEvent {
  link: DpLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: DpConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  purge(): Promise<void>
  stop(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: DpLog) => void): void
  on(event: 'progress', cb: (p: DpProgress) => void): void
}

export function setupDmPurge(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'dmpurge')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: DpConfig = { ...DP_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DP_DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (DmPurgeDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: DpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let progress: DpProgress = { running: false, scanned: 0, deleted: 0, failed: 0, target: 0 }
  let logs: DpLog[] = []

  const accounts = (): DpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DpState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    progress,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(DP.event, state())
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
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'dmpurge',
    nameKey: 'mod.dmpurge.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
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
  ipcMain.handle(DP.getState, (): DpState => state())
  ipcMain.handle(DP.setAccount, (_e, id: string | null): DpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(DP.connect, async (): Promise<DpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(DP.disconnect, (): DpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(DP.setConfig, (_e, patch: Partial<DpConfig>): DpState => {
    config = { ...config, ...(patch || {}) }
    if (patch && typeof patch.channelId === 'string') config.channelId = patch.channelId.replace(/\D/g, '')
    config.amount = Math.max(1, Math.min(DP_MAX_AMOUNT, Number(config.amount) || 1))
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(DP.purge, async (): Promise<DpState> => {
    void driver.purge()
    return state()
  })
  ipcMain.handle(DP.stop, (): DpState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(DP.clearLog, (): DpState => {
    logs = []
    push()
    return state()
  })

  flog.info('module DM Purge prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DP.getState)
    ipcMain.removeHandler(DP.setAccount)
    ipcMain.removeHandler(DP.connect)
    ipcMain.removeHandler(DP.disconnect)
    ipcMain.removeHandler(DP.setConfig)
    ipcMain.removeHandler(DP.purge)
    ipcMain.removeHandler(DP.stop)
    ipcMain.removeHandler(DP.clearLog)
  }
}
