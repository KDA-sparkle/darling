import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { UAT, type UatAccountRef, type UatConfig, type UatEvent, type UatLink, type UatState } from '@shared/useractivity'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import UserActivityDriver from './watch.js'

const flog = moduleLog('useractivity')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: UatConfig = {
  webhookUrl: '',
  targets: [],
  excludeServers: [],
  trackMessages: true,
  trackEdits: true,
  trackDeletes: true,
  trackReactions: false,
  trackVoice: true
}

interface StatusEvent {
  link: UatLink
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
  setConfig(patch: Partial<UatConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'activity', cb: (e: UatEvent) => void): void
}

export function setupUserActivity(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'useractivity')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: UatConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.targets)) config.targets = []
        if (!Array.isArray(config.excludeServers)) config.excludeServers = []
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

  const driver = new (UserActivityDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: UatLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let events: UatEvent[] = []
  let logs: UatState['logs'] = []

  const accounts = (): UatAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UatState => ({ link, tag, error, accountId, accounts: accounts(), config, events, logs })

  const push = (): void => {
    getWindow()?.webContents.send(UAT.event, state())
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
  driver.on('activity', (e) => {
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

  ipcMain.handle(UAT.getState, (): UatState => state())
  ipcMain.handle(UAT.setAccount, (_e, id: string | null): UatState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(UAT.setConfig, (_e, patch: Partial<UatConfig>): UatState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.targets)) config.targets = []
    if (!Array.isArray(config.excludeServers)) config.excludeServers = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(UAT.connect, async (): Promise<UatState> => {
    await connect()
    return state()
  })
  ipcMain.handle(UAT.disconnect, (): UatState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(UAT.addTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    if (/^\d{5,25}$/.test(id) && !config.targets.includes(id)) {
      config = { ...config, targets: [...config.targets, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(UAT.removeTarget, (_e, userId: string): UatState => {
    const id = String(userId || '').trim()
    config = { ...config, targets: config.targets.filter((t) => t !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(UAT.test, async () => driver.test())
  ipcMain.handle(UAT.clearFeed, (): UatState => {
    events = []
    return state()
  })
  ipcMain.handle(UAT.clearLog, (): UatState => {
    logs = []
    return state()
  })

  flog.info('module User Activity Tracker prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(UAT.getState)
    ipcMain.removeHandler(UAT.setAccount)
    ipcMain.removeHandler(UAT.setConfig)
    ipcMain.removeHandler(UAT.connect)
    ipcMain.removeHandler(UAT.disconnect)
    ipcMain.removeHandler(UAT.addTarget)
    ipcMain.removeHandler(UAT.removeTarget)
    ipcMain.removeHandler(UAT.test)
    ipcMain.removeHandler(UAT.clearFeed)
    ipcMain.removeHandler(UAT.clearLog)
  }
}
