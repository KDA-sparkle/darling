import { app, BrowserWindow, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TH, TH_SEED, TH_SEED_NAMES_EN, type ThState, type ThTheme, type ThVars } from '@shared/themes'

import { readSettings } from '../../store'

interface Store {
  themes: ThTheme[]
  activeId: string | null
  seeded: boolean
}

export function setupThemes(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'themes')
  const storePath = join(dir, 'store.json')

  const seed = (): ThTheme[] =>
    TH_SEED.map((t) => ({ ...t, id: randomUUID(), createdAt: Date.now() }))

  const load = (): Store => {
    try {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as Store
      return { themes: raw.themes ?? [], activeId: raw.activeId ?? null, seeded: raw.seeded ?? true }
    } catch {
      return { themes: seed(), activeId: null, seeded: true }
    }
  }
  // Until the user changes something, nothing is saved and the examples follow
  // the language. A file already there is never translated.
  let untouched = !existsSync(storePath)
  let store = load()

  const persist = (): void => {
    untouched = false
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  if (!untouched) persist()

  const state = (): ThState => {
    if (untouched) {
      const en = readSettings().lang === 'en'
      store.themes = store.themes.map((t, i) => ({ ...t, name: en ? TH_SEED_NAMES_EN[i] : TH_SEED[i].name }))
    }
    return { themes: store.themes, activeId: store.activeId }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(TH.event, state())
  }

  ipcMain.handle(TH.getState, () => state())

  ipcMain.handle(TH.save, (_e, name: string, vars: ThVars) => {
    store.themes.unshift({
      id: randomUUID(),
      name: (name ?? '').trim() || 'Thème',
      vars,
      createdAt: Date.now()
    })
    persist()
    emit()
    return state()
  })

  ipcMain.handle(TH.update, (_e, id: string, name: string, vars: ThVars) => {
    const t = store.themes.find((x) => x.id === id)
    if (t) {
      t.name = (name ?? '').trim() || t.name
      t.vars = vars
      persist()
      emit()
    }
    return state()
  })

  ipcMain.handle(TH.remove, (_e, id: string) => {
    store.themes = store.themes.filter((t) => t.id !== id)
    if (store.activeId === id) store.activeId = null
    persist()
    emit()
    return state()
  })

  ipcMain.handle(TH.setActive, (_e, id: string | null) => {
    store.activeId = id && store.themes.some((t) => t.id === id) ? id : null
    persist()
    emit()
    return state()
  })

  ipcMain.handle(TH.importThemes, (_e, list: { name: string; vars: ThVars }[]) => {
    if (Array.isArray(list)) {
      for (const it of list) {
        if (it && it.vars) {
          store.themes.unshift({
            id: randomUUID(),
            name: (it.name ?? '').trim() || 'Importé',
            vars: it.vars,
            createdAt: Date.now()
          })
        }
      }
      persist()
      emit()
    }
    return state()
  })

  return () => {
    ipcMain.removeHandler(TH.getState)
    ipcMain.removeHandler(TH.save)
    ipcMain.removeHandler(TH.update)
    ipcMain.removeHandler(TH.remove)
    ipcMain.removeHandler(TH.setActive)
    ipcMain.removeHandler(TH.importThemes)
  }
}
