import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GC, GC_DEFAULT_CONFIG, type GcAccountRef, type GcConfig, type GcGuild, type GcLink, type GcLog, type GcState } from '@shared/guildclone'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GuildCloneDriver from './guildclone.js'

const flog = moduleLog('guildclone')
const MAX_LOGS = 200

interface StatusEvent {
  link: GcLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: GcConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  listGuilds(): GcGuild[]
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: GcLog) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

export function setupGuildClone(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'guildclone')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: GcConfig = { ...GC_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...GC_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (GuildCloneDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: GcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let running = false
  let guilds: GcGuild[] = []
  let logs: GcLog[] = []

  const accounts = (): GcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GcState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    running,
    guilds,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(GC.event, state())
  }

  const refreshGuilds = (): void => {
    try {
      guilds = driver.isOnline() ? driver.listGuilds() : []
    } catch {
      guilds = []
    }
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    refreshGuilds()
    push()
  })
  driver.on('running', (r) => {
    running = r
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
    id: 'guildclone',
    nameKey: 'mod.guildclone.name',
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
      refreshGuilds()
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(GC.getState, (): GcState => state())
  ipcMain.handle(GC.setAccount, (_e, id: string | null): GcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GC.connect, async (): Promise<GcState> => {
    await consumer.connect()
    refreshGuilds()
    push()
    return state()
  })
  ipcMain.handle(GC.disconnect, (): GcState => {
    consumer.disconnect()
    guilds = []
    return state()
  })
  ipcMain.handle(GC.setConfig, (_e, patch: Partial<GcConfig>): GcState => {
    config = { ...config, ...(patch || {}) }
    if (patch && typeof patch.sourceId === 'string') config.sourceId = patch.sourceId.replace(/\D/g, '')
    if (patch && typeof patch.targetId === 'string') config.targetId = patch.targetId.replace(/\D/g, '')
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(GC.run, async (): Promise<GcState> => {
    void driver.run()
    return state()
  })
  ipcMain.handle(GC.stop, (): GcState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(GC.clearLog, (): GcState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Server Clone prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GC.getState)
    ipcMain.removeHandler(GC.setAccount)
    ipcMain.removeHandler(GC.connect)
    ipcMain.removeHandler(GC.disconnect)
    ipcMain.removeHandler(GC.setConfig)
    ipcMain.removeHandler(GC.run)
    ipcMain.removeHandler(GC.stop)
    ipcMain.removeHandler(GC.clearLog)
  }
}
