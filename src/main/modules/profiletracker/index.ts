import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PT, type PtAccountRef, type PtChange, type PtConfig, type PtLink, type PtState } from '@shared/profiletracker'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import ProfileTrackerDriver from './watch.js'

const flog = moduleLog('profiletracker')
const MAX_LOGS = 60
const MAX_CHANGES = 50

const DEFAULT_CONFIG: PtConfig = { targets: [] }

interface StatusEvent {
  link: PtLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface ChangeEvent {
  userId: string
  userName: string
  oldUrl: string | null
  newUrl: string | null
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(): void
  setConfig(patch: Partial<PtConfig>): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'change', cb: (c: ChangeEvent) => void): void
}

export function setupProfileTracker(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'profiletracker')
  const file = join(dir, 'config.json')
  const avatarsDir = join(dir, 'avatars')

  let accountId: string | null = null
  let config: PtConfig = { ...DEFAULT_CONFIG }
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

  const driver = new (ProfileTrackerDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: PtLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let changes: PtChange[] = []
  let logs: PtState['logs'] = []

  const accounts = (): PtAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PtState => ({ link, tag, error, accountId, accounts: accounts(), config, changes, logs })

  const push = (): void => {
    getWindow()?.webContents.send(PT.event, state())
  }
  const pushLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    push()
  }

  const saveImage = async (url: string | null, userId: string, kind: string): Promise<void> => {
    if (!url) return
    try {
      const res = await fetch(url)
      if (!res.ok) return
      const buf = Buffer.from(await res.arrayBuffer())
      if (!existsSync(avatarsDir)) mkdirSync(avatarsDir, { recursive: true })
      const ext = url.includes('.gif') ? 'gif' : 'png'
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      writeFileSync(join(avatarsDir, `${userId}_${kind}_${stamp}.${ext}`), buf)
    } catch (err) {
      pushLog('error', `sauvegarde image : ${(err as Error).message}`)
    }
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
  driver.on('change', (c) => {
    const change: PtChange = {
      id: `${c.userId}_${Date.now()}`,
      userId: c.userId,
      userName: c.userName,
      oldUrl: c.oldUrl,
      newUrl: c.newUrl,
      at: Date.now()
    }
    changes = [change, ...changes].slice(0, MAX_CHANGES)
    push()
    void saveImage(c.oldUrl, c.userId, 'ancien')
    void saveImage(c.newUrl, c.userId, 'nouveau')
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

  ipcMain.handle(PT.getState, (): PtState => state())
  ipcMain.handle(PT.setAccount, (_e, id: string | null): PtState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(PT.setConfig, (_e, patch: Partial<PtConfig>): PtState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.targets)) config.targets = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(PT.connect, async (): Promise<PtState> => {
    await connect()
    return state()
  })
  ipcMain.handle(PT.disconnect, (): PtState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(PT.addTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    if (/^\d{5,25}$/.test(id) && !config.targets.includes(id)) {
      config = { ...config, targets: [...config.targets, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(PT.removeTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').trim()
    config = { ...config, targets: config.targets.filter((t) => t !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(PT.reveal, (): { ok: boolean } => {
    if (existsSync(avatarsDir)) {
      shell.openPath(avatarsDir)
      return { ok: true }
    }
    return { ok: false }
  })
  ipcMain.handle(PT.clearLog, (): PtState => {
    logs = []
    return state()
  })

  flog.info('module Profile Tracker prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(PT.getState)
    ipcMain.removeHandler(PT.setAccount)
    ipcMain.removeHandler(PT.setConfig)
    ipcMain.removeHandler(PT.connect)
    ipcMain.removeHandler(PT.disconnect)
    ipcMain.removeHandler(PT.addTarget)
    ipcMain.removeHandler(PT.removeTarget)
    ipcMain.removeHandler(PT.reveal)
    ipcMain.removeHandler(PT.clearLog)
  }
}
