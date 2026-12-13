import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  AD,
  AD_DEFAULT_CONFIG,
  type AdAccountRef,
  type AdConfig,
  type AdLink,
  type AdLog,
  type AdState
} from '@shared/autodelete'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import AutoDeleteDriver from './autodelete.js'

const flog = moduleLog('autodelete')
const MAX_LOGS = 80

interface StatusEvent {
  link: AdLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DeletedEvent {
  channelId: string
  preview: string
  seconds: number
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AdConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'deleted', cb: (d: DeletedEvent) => void): void
  on(event: 'pending', cb: (n: number) => void): void
}

export function setupAutoDelete(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autodelete')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: AdConfig = { ...AD_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...AD_DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (AutoDeleteDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: AdLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let deletedCount = 0
  let pending = 0
  let logs: AdLog[] = []

  const accounts = (): AdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AdState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    deletedCount,
    pending,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(AD.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('deleted', (d) => {
    deletedCount += 1
    logs = [{ channelId: d.channelId, preview: d.preview, seconds: d.seconds, at: d.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('pending', (n) => {
    pending = n
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'autodelete',
    nameKey: 'mod.autodelete.name',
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
    },
    // Panel toggle on = start deleting your messages; off = stop.
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AD.getState, (): AdState => state())
  ipcMain.handle(AD.setAccount, (_e, id: string | null): AdState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AD.connect, async (): Promise<AdState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(AD.disconnect, (): AdState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AD.setEnabled, (_e, on: boolean): AdState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(AD.setConfig, (_e, patch: Partial<AdConfig>): AdState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(AD.clearLog, (): AdState => {
    logs = []
    deletedCount = 0
    return state()
  })

  flog.info('module Auto Delete prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AD.getState)
    ipcMain.removeHandler(AD.setAccount)
    ipcMain.removeHandler(AD.connect)
    ipcMain.removeHandler(AD.disconnect)
    ipcMain.removeHandler(AD.setEnabled)
    ipcMain.removeHandler(AD.setConfig)
    ipcMain.removeHandler(AD.clearLog)
  }
}
