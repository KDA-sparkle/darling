import { BrowserWindow, ipcMain } from 'electron'
import { GT, type GtAccountRef, type GtConfig, type GtLink, type GtState } from '@shared/guildtag'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import GuildTagDriver from './tag.js'

const flog = moduleLog('guildtag')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GtConfig = {
  enabled: false,
  intervalSeconds: 3600,
  tags: []
}

function sanitizeConfig(c: GtConfig): GtConfig {
  return {
    ...c,
    enabled: c.enabled === true,
    intervalSeconds: Number(c.intervalSeconds) || DEFAULT_CONFIG.intervalSeconds,
    tags: Array.isArray(c.tags) ? c.tags : []
  }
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
  // Per-account config (hub rework, Option B): each account rotates its own
  // tags. `config.enabled` stays the source of truth (the driver reads it);
  // the store's enabled flag mirrors it for the hub.
  const store = createPerAccountStore<GtConfig>({
    module: 'guildtag',
    defaults: { ...DEFAULT_CONFIG, tags: [] },
    sanitize: sanitizeConfig
  })
  for (const id of store.accountIds()) {
    const on = store.getConfig(id).enabled
    if (store.getEnabled(id) !== on) store.setEnabled(id, on)
  }
  const currentId = (): string | null => store.getCurrentAccountId()

  const driver = new (GuildTagDriver as unknown as { new (): DriverLike })()
  // Push the current account's config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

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
    accountId: currentId(),
    accounts: accounts(),
    config: store.getConfig(currentId()),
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
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own tags into the driver.
      applyToDriver()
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
      const id = currentId()
      store.patchConfig(id, { enabled: on })
      store.setEnabled(id, on)
      applyToDriver()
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
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    store.setEnabled(id, next.enabled)
    applyToDriver()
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

  flog.info('module Guild Tag Changer prêt (config par compte)')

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
