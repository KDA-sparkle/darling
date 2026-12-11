import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DL, type DlAccountRef, type DlConfig, type DlLink, type DlState } from '@shared/dmlogger'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import DmLoggerDriver from './log.js'

const flog = moduleLog('dmlogger')
const MAX_LOGS = 60

const DEFAULT_CONFIG: DlConfig = {
  webhookUrl: '',
  logReceived: true,
  logDeleted: true,
  logEdited: true,
  logSelf: false
}

interface StatusEvent {
  link: DlLink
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
  setConfig(patch: Partial<DlConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupDmLogger(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'dmlogger')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: DlConfig = { ...DEFAULT_CONFIG }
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

  const driver = new (DmLoggerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: DlLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logged = 0
  let logs: DlState['logs'] = []

  const accounts = (): DlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DlState => ({ link, tag, error, accountId, accounts: accounts(), config, logged, logs })

  const push = (): void => {
    getWindow()?.webContents.send(DL.event, state())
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

  ipcMain.handle(DL.getState, (): DlState => state())
  ipcMain.handle(DL.setAccount, (_e, id: string | null): DlState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(DL.setConfig, (_e, patch: Partial<DlConfig>): DlState => {
    config = { ...config, ...(patch || {}) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(DL.connect, async (): Promise<DlState> => {
    await connect()
    return state()
  })
  ipcMain.handle(DL.disconnect, (): DlState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(DL.test, async () => {
    return driver.test()
  })
  ipcMain.handle(DL.clearLog, (): DlState => {
    logs = []
    return state()
  })

  flog.info('module DM Logger prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DL.getState)
    ipcMain.removeHandler(DL.setAccount)
    ipcMain.removeHandler(DL.setConfig)
    ipcMain.removeHandler(DL.connect)
    ipcMain.removeHandler(DL.disconnect)
    ipcMain.removeHandler(DL.test)
    ipcMain.removeHandler(DL.clearLog)
  }
}
