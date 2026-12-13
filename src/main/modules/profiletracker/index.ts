import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { PT, type PtAccountRef, type PtChange, type PtConfig, type PtLink, type PtState } from '@shared/profiletracker'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import ProfileTrackerDriver from './watch.js'

const flog = moduleLog('profiletracker')
const MAX_LOGS = 60
const MAX_CHANGES = 50

const DEFAULT_CONFIG: PtConfig = { targets: [] }

function cleanTargets(arr: unknown): string[] {
  const out: string[] = []
  if (Array.isArray(arr)) {
    for (const raw of arr) {
      const id = String(raw ?? '').replace(/[<@!>]/g, '').trim()
      if (/^\d{5,25}$/.test(id) && !out.includes(id)) out.push(id)
    }
  }
  return out.slice(0, 200)
}

function sanitize(c: PtConfig): PtConfig {
  return { targets: cleanTargets(c.targets) }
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
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<PtConfig>): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'change', cb: (c: ChangeEvent) => void): void
}

export function setupProfileTracker(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'profiletracker')
  const avatarsDir = join(dir, 'avatars')

  // Per-account config + change feed (hub rework, Option B).
  const store = createPerAccountStore<PtConfig>({
    module: 'profiletracker',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const feed = new Map<string, PtChange[]>()
  const changesFor = (id: string | null): PtChange[] => {
    if (!id) return []
    let c = feed.get(id)
    if (!c) {
      c = []
      feed.set(id, c)
    }
    return c
  }

  const driver = new (ProfileTrackerDriver as unknown as { new (): DriverLike })()

  let link: PtLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: PtState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): PtAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): PtState => {
    const id = currentId()
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), changes: changesFor(id), logs }
  }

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
    const id = currentId()
    if (id) feed.set(id, [change, ...changesFor(id)].slice(0, MAX_CHANGES))
    push()
    void saveImage(c.oldUrl, c.userId, 'ancien')
    void saveImage(c.newUrl, c.userId, 'nouveau')
  })

  const consumer = makeConsumer({
    id: 'profiletracker',
    nameKey: 'mod.profiletracker.name',
    getActivity: () => ({ count: changesFor(currentId()).length, labelKey: 'sbact.changes' }),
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

  ipcMain.handle(PT.getState, (): PtState => state())
  ipcMain.handle(PT.setAccount, (_e, id: string | null): PtState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(PT.setConfig, (_e, patch: Partial<PtConfig>): PtState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(PT.connect, async (): Promise<PtState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(PT.disconnect, (): PtState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(PT.addTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyToDriver()
    }
    return state()
  })
  ipcMain.handle(PT.removeTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyToDriver()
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

  flog.info('module Profile Tracker prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
