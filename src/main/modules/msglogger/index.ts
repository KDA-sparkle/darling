import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ML, type MlAccountRef, type MlConfig, type MlLink, type MlServer, type MlState } from '@shared/msglogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import MsgLoggerDriver from './srvlog.js'

const flog = moduleLog('msglogger')
const MAX_LOGS = 60

const DEFAULT_CONFIG: MlConfig = {
  webhookUrl: '',
  logDeleted: true,
  logEdited: true,
  logBulk: true,
  includeDms: false
}

// Per account, this module keeps both the MlConfig and its own watched-servers
// list. The shared type only covers MlConfig, so we wrap both in a local type
// and store that per account (hub rework, Option B).
interface Stored {
  config: MlConfig
  servers: MlServer[]
}

const DEFAULTS: Stored = { config: { ...DEFAULT_CONFIG }, servers: [] }

function cleanServers(arr: unknown): MlServer[] {
  if (!Array.isArray(arr)) return []
  const out: MlServer[] = []
  for (const raw of arr) {
    const s = (raw || {}) as Record<string, unknown>
    const id = String(s.id ?? '').trim()
    if (/^\d{5,25}$/.test(id) && !out.some((x) => x.id === id)) {
      out.push({ id, name: typeof s.name === 'string' && s.name ? s.name : id })
    }
  }
  return out.slice(0, 100)
}

function sanitize(s: Stored): Stored {
  const c = (s.config || {}) as MlConfig
  return {
    config: {
      webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
      logDeleted: c.logDeleted !== false,
      logEdited: c.logEdited !== false,
      logBulk: c.logBulk !== false,
      includeDms: c.includeDms === true
    },
    servers: cleanServers(s.servers)
  }
}

// Convert the old flat file `{ accountId, config, servers }` into the per-account
// store shape before the store loads it (the generic migration only knows the
// `{ accountId, enabled, config }` layout, which would drop `servers`).
function premigrate(): void {
  const dir = join(app.getPath('userData'), 'msglogger')
  const file = join(dir, 'config.json')
  try {
    if (!existsSync(file)) return
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object') return
    if (raw.accounts && typeof raw.accounts === 'object') return // already new shape
    const id = typeof raw.accountId === 'string' ? raw.accountId : null
    const stored: Stored = sanitize({
      config: { ...DEFAULT_CONFIG, ...(raw.config && typeof raw.config === 'object' ? raw.config : {}) },
      servers: Array.isArray(raw.servers) ? raw.servers : []
    })
    const next = {
      accountId: id,
      accounts: id ? { [id]: { enabled: false, config: stored } } : {}
    }
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
    flog.info('config migrée vers le format par compte')
  } catch (err) {
    flog.warn(`pré-migration config : ${(err as Error).message}`)
  }
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<MlConfig>): void
  setServers(ids: string[]): void
  resolveGuild(id: string): { id: string; name: string } | null
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupMsgLogger(getWindow: () => BrowserWindow | null): () => void {
  premigrate()
  const store = createPerAccountStore<Stored>({
    module: 'msglogger',
    defaults: { ...DEFAULTS },
    sanitize
  })

  const driver = new (MsgLoggerDriver as unknown as { new (): DriverLike })()

  let link: MlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  // "logged" is a live counter, kept per account in memory (reset on restart).
  const logged = new Map<string, number>()
  let logs: MlState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): MlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  // Push the current account's config + watched servers into the driver.
  const applyToDriver = (): void => {
    const s = store.getConfig(currentId())
    driver.setConfig(s.config)
    driver.setServers(s.servers.map((x) => x.id))
  }
  applyToDriver()

  const state = (): MlState => {
    const id = currentId()
    const s = store.getConfig(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: s.config,
      servers: s.servers,
      logged: id ? logged.get(id) ?? 0 : 0,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(ML.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ ...l }, ...logs].slice(0, MAX_LOGS) // keeps the message link ids sent by the driver
    push()
  })
  driver.on('count', () => {
    const id = currentId()
    if (id) logged.set(id, (logged.get(id) ?? 0) + 1)
    push()
  })

  const consumer = makeConsumer({
    id: 'msglogger',
    nameKey: 'mod.msglogger.name',
    getActivity: () => ({ count: logged.get(currentId() ?? '') ?? 0, labelKey: 'sbact.logged' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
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

  ipcMain.handle(ML.getState, (): MlState => state())
  ipcMain.handle(ML.setAccount, (_e, id: string | null): MlState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(ML.setConfig, (_e, patch: Partial<MlConfig>): MlState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, config: { ...s.config, ...(patch || {}) } })
    applyToDriver()
    push()
    return state()
  })
  ipcMain.handle(ML.connect, async (): Promise<MlState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(ML.disconnect, (): MlState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(ML.addServer, (_e, serverId: string): MlState => {
    const gid = String(serverId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    if (/^\d{5,25}$/.test(gid) && !s.servers.some((x) => x.id === gid)) {
      const resolved = driver.resolveGuild(gid)
      store.setConfig(id, { ...s, servers: [...s.servers, { id: gid, name: resolved ? resolved.name : gid }] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(ML.removeServer, (_e, serverId: string): MlState => {
    const gid = String(serverId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, servers: s.servers.filter((x) => x.id !== gid) })
    applyToDriver()
    return state()
  })
  ipcMain.handle(ML.test, async () => {
    const d = driver as unknown as { postWebhook: (p: unknown) => Promise<{ ok: boolean; error?: string }> }
    return d.postWebhook({
      username: 'Server Message Logger',
      embeds: [{ title: 'Test Server Message Logger', description: 'Ceci est un test.', color: 0x8b5cf6 }]
    })
  })
  ipcMain.handle(ML.clearLog, (): MlState => {
    logs = []
    return state()
  })

  flog.info('module Server Message Logger prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(ML.getState)
    ipcMain.removeHandler(ML.setAccount)
    ipcMain.removeHandler(ML.setConfig)
    ipcMain.removeHandler(ML.connect)
    ipcMain.removeHandler(ML.disconnect)
    ipcMain.removeHandler(ML.addServer)
    ipcMain.removeHandler(ML.removeServer)
    ipcMain.removeHandler(ML.test)
    ipcMain.removeHandler(ML.clearLog)
  }
}
