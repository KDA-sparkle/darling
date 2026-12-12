import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { SAV, type SavAccountRef, type SavConfig, type SavEvent, type SavGuild, type SavLink, type SavState } from '@shared/serveractivity'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import ServerActivityDriver from './watch.js'

const flog = moduleLog('serveractivity')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: SavConfig = {
  serverId: '',
  webhookUrl: '',
  trackJoins: true,
  trackLeaves: true,
  trackBans: true,
  trackMessages: false,
  trackChannels: true,
  trackRoles: true
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<SavConfig>): void
  listGuilds(): SavGuild[]
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: SavGuild[]) => void): void
  on(event: 'activity', cb: (e: SavEvent) => void): void
}

export function setupServerActivity(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'serveractivity')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: SavConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (ServerActivityDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: SavLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: SavGuild[] = []
  let events: SavEvent[] = []
  let logs: SavState['logs'] = []

  const accounts = (): SavAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SavState => ({ link, tag, error, accountId, accounts: accounts(), guilds, config, events, logs })

  const push = (): void => {
    getWindow()?.webContents.send(SAV.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('activity', (e) => {
    events = [e, ...events].slice(0, MAX_EVENTS)
    push()
  })

  const consumer = makeConsumer({
    id: 'serveractivity',
    nameKey: 'mod.serveractivity.name',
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
      if (l !== 'online') guilds = []
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(SAV.getState, (): SavState => state())
  ipcMain.handle(SAV.setAccount, (_e, id: string | null): SavState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SAV.setConfig, (_e, patch: Partial<SavConfig>): SavState => {
    config = { ...config, ...(patch || {}) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(SAV.connect, async (): Promise<SavState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(SAV.disconnect, (): SavState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SAV.refresh, (): SavState => {
    guilds = driver.listGuilds()
    return state()
  })
  ipcMain.handle(SAV.test, async () => driver.test())
  ipcMain.handle(SAV.clearFeed, (): SavState => {
    events = []
    return state()
  })
  ipcMain.handle(SAV.clearLog, (): SavState => {
    logs = []
    return state()
  })

  flog.info('module Server Activity Viewer prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(SAV.getState)
    ipcMain.removeHandler(SAV.setAccount)
    ipcMain.removeHandler(SAV.setConfig)
    ipcMain.removeHandler(SAV.connect)
    ipcMain.removeHandler(SAV.disconnect)
    ipcMain.removeHandler(SAV.refresh)
    ipcMain.removeHandler(SAV.test)
    ipcMain.removeHandler(SAV.clearFeed)
    ipcMain.removeHandler(SAV.clearLog)
  }
}
