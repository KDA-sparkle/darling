import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { RL, type RlAccountRef, type RlConfig, type RlEvent, type RlLink, type RlState } from '@shared/reactlogger'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import ReactionLoggerDriver from './react.js'

const flog = moduleLog('reactlogger')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: RlConfig = { webhookUrl: '', mode: 'all', channels: [], logRemove: false }

interface StatusEvent {
  link: RlLink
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
  setConfig(patch: Partial<RlConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: (e: RlEvent) => void): void
}

function cleanId(raw: string): string {
  return String(raw || '').replace(/[<@!#&>]/g, '').trim()
}

export function setupReactLogger(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'reactlogger')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: RlConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.channels)) config.channels = []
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

  const driver = new (ReactionLoggerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: RlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let events: RlEvent[] = []
  let logs: RlState['logs'] = []

  const accounts = (): RlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): RlState => ({ link, tag, error, accountId, accounts: accounts(), config, events, logs })

  const push = (): void => {
    getWindow()?.webContents.send(RL.event, state())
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
  driver.on('reaction', (e) => {
    events = [e, ...events].slice(0, MAX_EVENTS)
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

  ipcMain.handle(RL.getState, (): RlState => state())
  ipcMain.handle(RL.setAccount, (_e, id: string | null): RlState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(RL.setConfig, (_e, patch: Partial<RlConfig>): RlState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.channels)) config.channels = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(RL.connect, async (): Promise<RlState> => {
    await connect()
    return state()
  })
  ipcMain.handle(RL.disconnect, (): RlState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(RL.addChannel, (_e, channelId: string): RlState => {
    const id = cleanId(channelId)
    if (/^\d{5,25}$/.test(id) && !config.channels.includes(id)) {
      config = { ...config, channels: [...config.channels, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(RL.removeChannel, (_e, channelId: string): RlState => {
    const id = String(channelId || '').trim()
    config = { ...config, channels: config.channels.filter((c) => c !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(RL.test, async () => driver.test())
  ipcMain.handle(RL.clearFeed, (): RlState => {
    events = []
    return state()
  })
  ipcMain.handle(RL.clearLog, (): RlState => {
    logs = []
    return state()
  })

  flog.info('module Reaction Logger prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(RL.getState)
    ipcMain.removeHandler(RL.setAccount)
    ipcMain.removeHandler(RL.setConfig)
    ipcMain.removeHandler(RL.connect)
    ipcMain.removeHandler(RL.disconnect)
    ipcMain.removeHandler(RL.addChannel)
    ipcMain.removeHandler(RL.removeChannel)
    ipcMain.removeHandler(RL.test)
    ipcMain.removeHandler(RL.clearFeed)
    ipcMain.removeHandler(RL.clearLog)
  }
}
