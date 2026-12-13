import { BrowserWindow, ipcMain } from 'electron'
import { GC, GC_DEFAULT_CONFIG, type GcAccountRef, type GcConfig, type GcGuild, type GcLink, type GcLog, type GcState } from '@shared/guildclone'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

function sanitizeConfig(c: GcConfig): GcConfig {
  return {
    ...c,
    sourceId: String(c.sourceId ?? '').replace(/\D/g, ''),
    targetId: String(c.targetId ?? '').replace(/\D/g, '')
  }
}

export function setupGuildClone(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<GcConfig>({
    module: 'guildclone',
    defaults: { ...GC_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  const driver = new (GuildCloneDriver as unknown as { new (): DriverLike })()
  // Push the current account's config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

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
    accountId: currentId(),
    accounts: accounts(),
    config: store.getConfig(currentId()),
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
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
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

  flog.info('module Server Clone prêt (config par compte)')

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
