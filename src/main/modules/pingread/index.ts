import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PA, PA_DEFAULT_CONFIG, type PaAccountRef, type PaConfig, type PaLink, type PaLog, type PaState } from '@shared/pingread'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

export function setupPingRead(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'pingread')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: PaConfig = { ...PA_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...PA_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (PingReadDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: PaLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let readCount = 0
  let logs: PaLog[] = []

  const accounts = (): PaAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PaState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    readCount,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PA.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('read', (r) => {
    readCount += 1
    logs = [{ guild: r.guild, author: r.author, at: r.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'pingread',
    nameKey: 'mod.pingread.name',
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
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PA.getState, (): PaState => state())
  ipcMain.handle(PA.setAccount, (_e, id: string | null): PaState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(PA.connect, async (): Promise<PaState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(PA.disconnect, (): PaState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(PA.setEnabled, (_e, on: boolean): PaState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(PA.setConfig, (_e, patch: Partial<PaConfig>): PaState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(PA.clearLog, (): PaState => {
    logs = []
    readCount = 0
    return state()
  })

  flog.info('module Ping Auto Read prêt')

  return () => {
    try {
      consumer.dispose()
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
