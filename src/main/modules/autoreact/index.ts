import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AR, type ArAccountRef, type ArConfig, type ArLink, type ArState } from '@shared/autoreact'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import AutoReactDriver from './react.js'

const flog = moduleLog('autoreact')
const MAX_LOGS = 60

const DEFAULT_CONFIG: ArConfig = {
  enabled: false,
  mode: 'mirror',
  emojis: ['👍'],
  guildId: '',
  channelIds: [],
  targetUserId: '',
  delaySeconds: 0,
  ignoreBots: true
}

interface StatusEvent {
  link: ArLink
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
  setConfig(config: ArConfig): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: () => void): void
}

export function setupAutoReact(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autoreact')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: ArConfig = { ...DEFAULT_CONFIG }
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

  const driver = new (AutoReactDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: ArLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let reactions = 0
  let logs: ArState['logs'] = []

  const accounts = (): ArAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ArState => ({ link, tag, error, accountId, accounts: accounts(), config, reactions, logs })

  const push = (): void => {
    getWindow()?.webContents.send(AR.event, state())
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
  driver.on('reaction', () => {
    reactions += 1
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
    driver.setConfig(config)
    await driver.connect(token)
  }

  ipcMain.handle(AR.getState, (): ArState => state())
  ipcMain.handle(AR.setAccount, (_e, id: string | null): ArState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(AR.setConfig, (_e, patch: Partial<ArConfig>): ArState => {
    config = { ...config, ...patch }
    if (Array.isArray(config.emojis)) config.emojis = config.emojis.slice(0, 5)
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(AR.connect, async (): Promise<ArState> => {
    await connect()
    return state()
  })
  ipcMain.handle(AR.disconnect, (): ArState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(AR.clearLog, (): ArState => {
    logs = []
    return state()
  })

  flog.info('module Auto React prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AR.getState)
    ipcMain.removeHandler(AR.setAccount)
    ipcMain.removeHandler(AR.setConfig)
    ipcMain.removeHandler(AR.connect)
    ipcMain.removeHandler(AR.disconnect)
    ipcMain.removeHandler(AR.clearLog)
  }
}
