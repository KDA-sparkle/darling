import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AFK, AFK_DEFAULT_CONFIG, type AfkAccountRef, type AfkConfig, type AfkLink, type AfkLog, type AfkState } from '@shared/afk'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import AfkDriver from './afk.js'

const flog = moduleLog('afk')
const MAX_LOGS = 80

interface StatusEvent {
  link: AfkLink
  tag: string | null
  error: string | null
}
interface ReplyEvent {
  author: string
  content: string
  replied: boolean
  at: number
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: AfkConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'reply', cb: (r: ReplyEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupAfk(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'afk')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: AfkConfig = { ...AFK_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...AFK_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (AfkDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: AfkLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let repliedCount = 0
  let logs: AfkLog[] = []

  const accounts = (): AfkAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AfkState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    repliedCount,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(AFK.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('reply', (r) => {
    if (r.replied) repliedCount += 1
    logs = [{ author: r.author, content: r.content, replied: r.replied, at: r.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'afk',
    nameKey: 'mod.afk.name',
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
    // Panel toggle on = connect AND start replying; off = stop + disconnect.
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AFK.getState, (): AfkState => state())
  ipcMain.handle(AFK.setAccount, (_e, id: string | null): AfkState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AFK.connect, async (): Promise<AfkState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(AFK.disconnect, (): AfkState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AFK.setEnabled, (_e, on: boolean): AfkState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(AFK.setConfig, (_e, patch: Partial<AfkConfig>): AfkState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(AFK.clearLog, (): AfkState => {
    logs = []
    repliedCount = 0
    return state()
  })

  flog.info('module AFK prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AFK.getState)
    ipcMain.removeHandler(AFK.setAccount)
    ipcMain.removeHandler(AFK.connect)
    ipcMain.removeHandler(AFK.disconnect)
    ipcMain.removeHandler(AFK.setEnabled)
    ipcMain.removeHandler(AFK.setConfig)
    ipcMain.removeHandler(AFK.clearLog)
  }
}
