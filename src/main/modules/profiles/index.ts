import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { WS, WS_SEED, type WsProfile, type WsSettings } from '@shared/profiles'

interface Store {
  profiles: WsProfile[]
  seeded: boolean
}

export function setupProfiles(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'profiles')
  const storePath = join(dir, 'store.json')

  const seed = (): WsProfile[] =>
    WS_SEED.map((p) => ({ ...p, id: randomUUID(), createdAt: Date.now() }))

  const load = (): Store => {
    try {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as Store
      return { profiles: raw.profiles ?? [], seeded: raw.seeded ?? true }
    } catch {
      return { profiles: seed(), seeded: true }
    }
  }
  let store = load()

  const persist = (): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  persist()

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(WS.event, store.profiles)
  }

  ipcMain.handle(WS.getProfiles, () => store.profiles)

  ipcMain.handle(WS.saveProfile, (_e, name: string, emoji: string, settings: WsSettings) => {
    store.profiles.unshift({
      id: randomUUID(),
      name: (name ?? '').trim() || 'Profil',
      emoji: (emoji ?? '').trim() || '⭐',
      settings,
      createdAt: Date.now()
    })
    persist()
    emit()
    return store.profiles
  })

  ipcMain.handle(WS.updateProfile, (_e, id: string, settings: WsSettings) => {
    const p = store.profiles.find((x) => x.id === id)
    if (p) {
      p.settings = settings
      persist()
      emit()
    }
    return store.profiles
  })

  ipcMain.handle(WS.deleteProfile, (_e, id: string) => {
    store.profiles = store.profiles.filter((p) => p.id !== id)
    persist()
    emit()
    return store.profiles
  })

  return () => {
    ipcMain.removeHandler(WS.getProfiles)
    ipcMain.removeHandler(WS.saveProfile)
    ipcMain.removeHandler(WS.updateProfile)
    ipcMain.removeHandler(WS.deleteProfile)
  }
}
