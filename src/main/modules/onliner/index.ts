import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  ON,
  ON_DEFAULT_PROFILE,
  type OnAccount,
  type OnLog,
  type OnProfile,
  type OnState
} from '@shared/onliner'
import Onliner from './onliner.js'
import { moduleLog } from '../../logging'
import { documentFile, isEntry, parseObject } from '../../vaultFile'
import { isUnreadable, sealedList } from '../../sealedUrl'

// Shape of the js driver instance (it is untyped JS; mirror what we call).
interface DriverProfile {
  names: string[]
  bios: string[]
  activities: string[]
  status: OnProfile['status']
  activityType: OnProfile['activityType']
  pronouns: OnProfile['pronouns']
  avatarPaths: string[]
}
interface OnlinerInstance {
  connect(id: string, token: string, profile: DriverProfile | null): Promise<unknown>
  applyProfile(entry: unknown, profile: DriverProfile): Promise<void>
  applyAll(profile: DriverProfile): Promise<void>
  disconnect(id: string): void
  stopAll(): Promise<void>
  list(): OnAccount[]
  on(event: 'log', cb: (l: OnLog) => void): void
  on(event: 'accounts', cb: (a: OnAccount[]) => void): void
}

interface StoredAccount {
  id: string
  enc: string
}
interface Store {
  accounts: StoredAccount[]
  profile: OnProfile
}

const encOk = (): boolean => {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}
const encStr = (s: string): string => safeStorage.encryptString(s).toString('base64')
const decStr = (b64: string): string | null => {
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'))
  } catch {
    return null
  }
}

const splitLines = (text: string): string[] =>
  (text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

export function setupOnliner(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'onliner')
  const storePath = join(dir, 'store.json')

  const empty = (): Store => ({ accounts: [], profile: { ...ON_DEFAULT_PROFILE } })
  const disk = documentFile<Store>(storePath, {
    name: 'onliner',
    parse: (text) => parseObject(text, (o) => o.accounts === undefined || (Array.isArray(o.accounts) && o.accounts.every(isEntry))),
    empty
  })
  const load = (): Store => {
    const raw = disk.load()
    return { accounts: raw.accounts ?? [], profile: { ...ON_DEFAULT_PROFILE, ...raw.profile } }
  }
  let store = load()

  const watchSecrets = sealedList('onliner', storePath)
  watchSecrets(store.accounts.map((a) => a.enc))
  const persist = (): void => {
    if (disk.save(store)) watchSecrets(store.accounts.map((a) => a.enc))
  }

  const driver = new Onliner() as unknown as OnlinerInstance
  let running = false
  let runId = 0 // bumped by stop, so a pending start loop gives up
  let logs: OnLog[] = []
  // Live account states keyed by id, fed by the driver's `accounts` event.
  let liveAccounts: OnAccount[] = []

  const toDriverProfile = (p: OnProfile): DriverProfile => ({
    names: splitLines(p.names),
    bios: splitLines(p.bios),
    activities: splitLines(p.activities),
    status: p.status,
    activityType: p.activityType,
    pronouns: p.pronouns,
    avatarPaths: p.avatarPaths
  })

  // Remembered once readable: the state is rebuilt at every log line.
  const readable = new Set<string>()
  const unreadable = (enc: string): boolean => {
    if (readable.has(enc)) return false
    if (isUnreadable(enc)) return true
    readable.add(enc)
    return false
  }

  // Merge persisted accounts (offline placeholders) with live driver states.
  const accountsView = (): OnAccount[] => {
    const byId = new Map(liveAccounts.map((a) => [a.id, a]))
    return store.accounts.map((a) => ({
      ...(byId.get(a.id) ?? { id: a.id, tag: null, avatar: null, link: 'offline' as const, error: null }),
      unreadable: unreadable(a.enc)
    }))
  }

  const state = (): OnState => ({
    encryptionOk: encOk(),
    running,
    accounts: accountsView(),
    count: store.accounts.length,
    profile: store.profile,
    logs: logs.slice(-300)
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(ON.event, state())
  }

  const flog = moduleLog('onliner')
  driver.on('log', (entry: OnLog) => {
    logs.push(entry)
    if (logs.length > 400) logs = logs.slice(-300)
    flog.write(entry.level, entry.tag ? `[${entry.tag}] ${entry.text}` : entry.text)
    emit()
  })
  driver.on('accounts', (list: OnAccount[]) => {
    liveAccounts = list
    emit()
  })

  // --------------------------------------------------------------- handlers
  ipcMain.handle(ON.getState, () => state())

  ipcMain.handle(ON.addTokens, (_e, text: string) => {
    if (!encOk()) return { ok: false, added: 0 }
    const existing = new Set(
      store.accounts.map((a) => decStr(a.enc)).filter((t): t is string => !!t)
    )
    let added = 0
    for (const raw of splitLines(text)) {
      const token = raw.replace(/^["']|["',]$/g, '').trim()
      if (!token || existing.has(token)) continue
      existing.add(token)
      store.accounts.push({ id: randomUUID(), enc: encStr(token) })
      added++
    }
    if (added) {
      persist()
      emit()
    }
    return { ok: true, added }
  })

  ipcMain.handle(ON.removeAccount, (_e, id: string) => {
    store.accounts = store.accounts.filter((a) => a.id !== id)
    driver.disconnect(id)
    persist()
    emit()
    return state()
  })

  ipcMain.handle(ON.setProfile, (_e, patch: Partial<OnProfile>) => {
    store.profile = { ...store.profile, ...patch }
    persist()
    emit()
    return state()
  })

  ipcMain.handle(ON.pickAvatars, async (): Promise<string[]> => {
    const win = getWindow()
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Choisir des avatars',
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif'] }]
        })
      : { canceled: true, filePaths: [] }
    if (res.canceled) return store.profile.avatarPaths
    store.profile.avatarPaths = res.filePaths
    persist()
    emit()
    return res.filePaths
  })

  ipcMain.handle(ON.start, async () => {
    if (running) return state()
    running = true
    const run = ++runId
    emit()
    const profile = toDriverProfile(store.profile)
    // Connect sequentially with a small gap so a burst of logins is less
    // likely to trip Discord's rate limiting.
    for (const a of store.accounts) {
      if (run !== runId) break
      if (!store.accounts.includes(a)) continue // removed meanwhile
      const token = decStr(a.enc)
      if (!token) continue
      await driver.connect(a.id, token, profile)
      await new Promise((r) => setTimeout(r, 1500))
    }
    return state()
  })

  ipcMain.handle(ON.stop, async () => {
    runId++
    await driver.stopAll()
    running = false
    liveAccounts = []
    emit()
    return state()
  })

  ipcMain.handle(ON.applyAll, async () => {
    await driver.applyAll(toDriverProfile(store.profile))
    return state()
  })

  ipcMain.handle(ON.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  return () => {
    runId++
    void driver.stopAll()
    ipcMain.removeHandler(ON.getState)
    ipcMain.removeHandler(ON.addTokens)
    ipcMain.removeHandler(ON.removeAccount)
    ipcMain.removeHandler(ON.setProfile)
    ipcMain.removeHandler(ON.pickAvatars)
    ipcMain.removeHandler(ON.start)
    ipcMain.removeHandler(ON.stop)
    ipcMain.removeHandler(ON.applyAll)
    ipcMain.removeHandler(ON.clearLogs)
  }
}
