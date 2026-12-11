import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ST, type StAccountRef, type StConfig, type StEvent, type StLink, type StState } from '@shared/statustracker'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import StatusTrackerDriver from './track.js'

const flog = moduleLog('statustracker')
const MAX_LOGS = 60
const MAX_EVENTS = 50

const DEFAULT_CONFIG: StConfig = { webhookUrl: '', targets: [], trackActivities: true }

interface StatusEvent {
  link: StLink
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
  setConfig(patch: Partial<StConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'event', cb: (e: StEvent) => void): void
}

export function setupStatusTracker(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'statustracker')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: StConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.targets)) config.targets = []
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

  const driver = new (StatusTrackerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: StLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let events: StEvent[] = []
  let logs: StState['logs'] = []

  const accounts = (): StAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): StState => ({ link, tag, error, accountId, accounts: accounts(), config, events, logs })

  const push = (): void => {
    getWindow()?.webContents.send(ST.event, state())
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
  driver.on('event', (e) => {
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

  ipcMain.handle(ST.getState, (): StState => state())
  ipcMain.handle(ST.setAccount, (_e, id: string | null): StState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(ST.setConfig, (_e, patch: Partial<StConfig>): StState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.targets)) config.targets = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(ST.connect, async (): Promise<StState> => {
    await connect()
    return state()
  })
  ipcMain.handle(ST.disconnect, (): StState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(ST.addTarget, (_e, userId: string): StState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    if (/^\d{5,25}$/.test(id) && !config.targets.includes(id)) {
      config = { ...config, targets: [...config.targets, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(ST.removeTarget, (_e, userId: string): StState => {
    const id = String(userId || '').trim()
    config = { ...config, targets: config.targets.filter((t) => t !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(ST.test, async () => driver.test())
  ipcMain.handle(ST.clearLog, (): StState => {
    logs = []
    return state()
  })

  flog.info('module Status Tracker prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(ST.getState)
    ipcMain.removeHandler(ST.setAccount)
    ipcMain.removeHandler(ST.setConfig)
    ipcMain.removeHandler(ST.connect)
    ipcMain.removeHandler(ST.disconnect)
    ipcMain.removeHandler(ST.addTarget)
    ipcMain.removeHandler(ST.removeTarget)
    ipcMain.removeHandler(ST.test)
    ipcMain.removeHandler(ST.clearLog)
  }
}
