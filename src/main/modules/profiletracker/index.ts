import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { PT, type PtAccountRef, type PtChange, type PtConfig, type PtLink, type PtState } from '@shared/profiletracker'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // Per account, in memory (reset on restart): change feed + logs.
  const feed = new Map<string, PtChange[]>()
  const changesFor = (id: string | null): PtChange[] => (id ? feed.get(id) ?? [] : [])
  const logsByAcct = new Map<string, PtState['logs']>()
  const logsFor = (id: string | null): PtState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): PtAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PtState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as PtLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      changes: changesFor(id),
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(PT.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }
  const addLog = (id: string, level: string, text: string): void => {
    logsByAcct.set(id, [{ level, text, at: Date.now() }, ...logsFor(id)].slice(0, MAX_LOGS))
    sendIfSelected(id)
  }

  const saveImage = async (url: string | null, userId: string, kind: string, id: string): Promise<void> => {
    if (!url) return
    try {
      const res = await fetch(url)
      if (!res.ok) {
        addLog(id, 'error', `sauvegarde image : avatar indisponible (HTTP ${res.status})`)
        return
      }
      const buf = Buffer.from(await res.arrayBuffer())
      if (!existsSync(avatarsDir)) mkdirSync(avatarsDir, { recursive: true })
      const ext = url.includes('.gif') ? 'gif' : 'png'
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      writeFileSync(join(avatarsDir, `${userId}_${kind}_${stamp}.${ext}`), buf)
    } catch (err) {
      addLog(id, 'error', `sauvegarde image : ${(err as Error).message}`)
    }
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (ProfileTrackerDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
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
      feed.set(id, [change, ...changesFor(id)].slice(0, MAX_CHANGES))
      sendIfSelected(id)
      multi.refresh()
      void saveImage(c.oldUrl, c.userId, 'ancien', id)
      void saveImage(c.newUrl, c.userId, 'nouveau', id)
    })
    return driver
  }

  const multi = makeMultiConsumer<PtConfig>({
    id: 'profiletracker',
    nameKey: 'mod.profiletracker.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: changesFor(id).length, labelKey: 'sbact.changes' })
  })

  void multi.resumeSaved()

  const applyLive = (id: string | null): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(store.getConfig(id))
  }

  ipcMain.handle(PT.getState, (): PtState => state())
  ipcMain.handle(PT.setAccount, (_e, id: string | null): PtState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(PT.setConfig, (_e, patch: Partial<PtConfig>): PtState => {
    store.patchConfig(currentId(), patch || {})
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(PT.connect, async (): Promise<PtState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(PT.disconnect, (): PtState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(PT.addTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').replace(/[<@!>]/g, '').trim()
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.targets.includes(id)) {
      store.patchConfig(currentId(), { targets: [...cfg.targets, id] })
      applyLive(currentId())
    }
    return state()
  })
  ipcMain.handle(PT.removeTarget, (_e, userId: string): PtState => {
    const id = String(userId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { targets: cfg.targets.filter((t) => t !== id) })
    applyLive(currentId())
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
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Profile Tracker prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('profiletracker', {
    fields: [
      { kind: 'list', key: 'targets', label: 'Membres suivis (IDs)', labelEn: 'Tracked members (IDs)', itemMax: 30, maxItems: 200, placeholder: 'ID utilisateur' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<PtConfig>)
      applyLive(accountId)
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
    try {
      multi.dispose()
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
