import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ML, type MlAccountRef, type MlConfig, type MlLink, type MlServer, type MlState } from '@shared/msglogger'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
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

interface StatusEvent {
  link: MlLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(): void
  setConfig(patch: Partial<MlConfig>): void
  setServers(ids: string[]): void
  resolveGuild(id: string): { id: string; name: string } | null
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupMsgLogger(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'msglogger')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: MlConfig = { ...DEFAULT_CONFIG }
  let servers: MlServer[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DEFAULT_CONFIG, ...raw.config }
      if (Array.isArray(raw.servers)) servers = raw.servers.filter((s: MlServer) => s && s.id)
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, config, servers }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (MsgLoggerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
  driver.setServers(servers.map((s) => s.id))

  let link: MlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logged = 0
  let logs: MlState['logs'] = []

  const accounts = (): MlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): MlState => ({ link, tag, error, accountId, accounts: accounts(), config, servers, logged, logs })

  const push = (): void => {
    getWindow()?.webContents.send(ML.event, state())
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
  driver.on('count', () => {
    logged += 1
    push()
  })

  const connect = async (): Promise<void> => {
    if (!accountId || !listEntries().some((e) => e.id === accountId)) {
      error = 'aucun-compte'
      link = 'error'
      push()
      return
    }
    const token = revealEntry(accountId)
    if (!token) {
      error = 'token-introuvable'
      link = 'error'
      push()
      return
    }
    link = 'connecting'
    error = null
    push()
    await driver.connect(token)
  }

  ipcMain.handle(ML.getState, (): MlState => state())
  ipcMain.handle(ML.setAccount, (_e, id: string | null): MlState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(ML.setConfig, (_e, patch: Partial<MlConfig>): MlState => {
    config = { ...config, ...(patch || {}) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(ML.connect, async (): Promise<MlState> => {
    await connect()
    return state()
  })
  ipcMain.handle(ML.disconnect, (): MlState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(ML.addServer, (_e, serverId: string): MlState => {
    const id = String(serverId || '').trim()
    if (/^\d{5,25}$/.test(id) && !servers.some((s) => s.id === id)) {
      const resolved = driver.resolveGuild(id)
      servers = [...servers, { id, name: resolved ? resolved.name : id }]
      driver.setServers(servers.map((s) => s.id))
      save()
    }
    return state()
  })
  ipcMain.handle(ML.removeServer, (_e, serverId: string): MlState => {
    const id = String(serverId || '').trim()
    servers = servers.filter((s) => s.id !== id)
    driver.setServers(servers.map((s) => s.id))
    save()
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

  flog.info('module Server Message Logger prêt')

  return () => {
    try {
      driver.disconnect()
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
