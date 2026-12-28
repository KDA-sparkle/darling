import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { QM, QM_SEED, QM_SEED_EN, type QmMessage, type QmState } from '@shared/quickmsg'

import { readSettings } from '../../store'

interface Store {
  messages: QmMessage[]
  seeded: boolean
}

export function setupQuickMsg(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'quickmsg')
  const storePath = join(dir, 'store.json')

  const seed = (): QmMessage[] =>
    QM_SEED.map((m) => ({ ...m, id: randomUUID(), createdAt: Date.now(), uses: 0 }))

  const load = (): Store => {
    try {
      const raw = JSON.parse(readFileSync(storePath, 'utf8')) as Store
      return { messages: raw.messages ?? [], seeded: raw.seeded ?? true }
    } catch {
      return { messages: seed(), seeded: true }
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

  const state = (): QmState => {
    if (untouched) {
      const examples = readSettings().lang === 'en' ? QM_SEED_EN : QM_SEED
      store.messages = store.messages.map((m, i) => ({ ...m, ...examples[i] }))
    }
    return { messages: store.messages }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(QM.event, state())
  }

  const clean = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

  ipcMain.handle(QM.getState, () => state())

  ipcMain.handle(QM.save, (_e, msg: Partial<QmMessage>): QmMessage => {
    const existing = msg.id ? store.messages.find((m) => m.id === msg.id) : null
    if (existing) {
      existing.title = clean(msg.title) || existing.title
      existing.body = typeof msg.body === 'string' ? msg.body : existing.body
      existing.category = clean(msg.category) || existing.category
      persist()
      emit()
      return existing
    }
    const created: QmMessage = {
      id: randomUUID(),
      title: clean(msg.title) || 'Sans titre',
      body: typeof msg.body === 'string' ? msg.body : '',
      category: clean(msg.category) || 'Général',
      createdAt: Date.now(),
      uses: 0
    }
    store.messages.unshift(created)
    persist()
    emit()
    return created
  })

  ipcMain.handle(QM.remove, (_e, id: string) => {
    store.messages = store.messages.filter((m) => m.id !== id)
    persist()
    emit()
    return state()
  })

  ipcMain.handle(QM.bumpUse, (_e, id: string) => {
    const m = store.messages.find((x) => x.id === id)
    if (m) {
      m.uses += 1
      persist()
      emit()
    }
  })

  ipcMain.handle(QM.importMessages, (_e, list: Partial<QmMessage>[]) => {
    if (Array.isArray(list)) {
      for (const m of list) {
        store.messages.unshift({
          id: randomUUID(),
          title: clean(m.title) || 'Importé',
          body: typeof m.body === 'string' ? m.body : '',
          category: clean(m.category) || 'Importé',
          createdAt: Date.now(),
          uses: 0
        })
      }
      persist()
      emit()
    }
    return state()
  })

  ipcMain.handle(QM.exportAll, async () => {
    const win = getWindow()
    const def = join(dir, `quick-messages-${Date.now()}.json`)
    const res = win
      ? await dialog.showSaveDialog(win, {
          title: 'Exporter les messages',
          defaultPath: def,
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
      : { canceled: false, filePath: def }
    if (res.canceled || !res.filePath) return { ok: false }
    try {
      writeFileSync(res.filePath, JSON.stringify(store.messages, null, 2), 'utf8')
      return { ok: true, path: res.filePath, count: store.messages.length }
    } catch {
      return { ok: false }
    }
  })

  return () => {
    ipcMain.removeHandler(QM.getState)
    ipcMain.removeHandler(QM.save)
    ipcMain.removeHandler(QM.remove)
    ipcMain.removeHandler(QM.bumpUse)
    ipcMain.removeHandler(QM.importMessages)
    ipcMain.removeHandler(QM.exportAll)
  }
}
