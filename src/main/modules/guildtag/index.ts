import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GT, type GtAccountRef, type GtConfig, type GtLink, type GtState } from '@shared/guildtag'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GuildTagDriver from './tag.js'

const flog = moduleLog('guildtag')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GtConfig = {
  enabled: false,
  intervalSeconds: 3600,
  tags: []
}

interface StatusEvent {
  link: GtLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  disconnect(): void
  setConfig(patch: Partial<GtConfig>): void
  start(): void
  stop(): void
  applyIndex(i: number): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
  on(event: 'index', cb: (i: number) => void): void
}

export function setupGuildTag(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'guildtag')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: GtConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.tags)) config.tags = []
      }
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

  const driver = new (GuildTagDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: GtLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let running = false
  let currentIndex = 0
  let logs: GtState['logs'] = []

  const accounts = (): GtAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GtState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    running,
    currentIndex,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(GT.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('running', (r) => {
    running = r
    push()
  })
  driver.on('index', (i) => {
    currentIndex = i
    push()
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'guildtag',
    nameKey: 'mod.guildtag.name',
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
      if (l === 'offline') running = false
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    // Panel toggle on = connect AND rotate the tag; off = stop + disconnect.
    onActiveChange: (on) => {
      config = { ...config, enabled: on }
      driver.setConfig(config)
      save()
      if (on) driver.start()
      else driver.stop()
      push()
    }
  })

  ipcMain.handle(GT.getState, (): GtState => state())
  ipcMain.handle(GT.setAccount, (_e, id: string | null): GtState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GT.setConfig, (_e, patch: Partial<GtConfig>): GtState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.tags)) config.tags = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(GT.connect, async (): Promise<GtState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(GT.disconnect, (): GtState => {
    consumer.disconnect()
    running = false
    return state()
  })
  ipcMain.handle(GT.start, (): GtState => {
    driver.start()
    return state()
  })
  ipcMain.handle(GT.stop, (): GtState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(GT.applyNow, async (_e, index: number) => {
    return driver.applyIndex(Number(index) || 0)
  })
  ipcMain.handle(GT.clearLog, (): GtState => {
    logs = []
    return state()
  })

  flog.info('module Guild Tag Changer prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GT.getState)
    ipcMain.removeHandler(GT.setAccount)
    ipcMain.removeHandler(GT.setConfig)
    ipcMain.removeHandler(GT.connect)
    ipcMain.removeHandler(GT.disconnect)
    ipcMain.removeHandler(GT.start)
    ipcMain.removeHandler(GT.stop)
    ipcMain.removeHandler(GT.applyNow)
    ipcMain.removeHandler(GT.clearLog)
  }
}
