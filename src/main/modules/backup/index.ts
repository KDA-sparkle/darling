import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { basename, join, relative, resolve, sep, dirname } from 'node:path'
import {
  BK,
  BACKUP_VERSION,
  BACKUP_EXT,
  type BkExportResult,
  type BkImportResult,
  type BkInfo,
  type BkItem
} from '@shared/backup'
import { moduleLog } from '../../logging'
import { writeFileAtomic } from '../../vaultFile'
import { linkSettingsOnly } from '../link/store'

const flog = moduleLog('backup')

// Chromium/Electron caches + our own logs: never part of a config backup.
const SKIP_DIRS = new Set([
  'logs',
  'Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'Code Cache',
  'blob_storage',
  'Local Storage',
  'Session Storage',
  'Shared Dictionary',
  'Network',
  'Crashpad',
  'component_crx_cache',
  'extensions_crx_cache',
  'Partitions',
  'Service Worker'
])
const MAX_FILE = 10 * 1024 * 1024 // 10 MB per file
const MAX_TOTAL = 60 * 1024 * 1024 // 60 MB total

interface BackupFile {
  path: string
  data: string // base64
}
interface BackupDoc {
  magic: 'darling-backup'
  version: number
  createdAt: number
  app: string
  files: BackupFile[]
}

function walk(root: string): string[] {
  const out: string[] = []
  const rec = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue
        rec(join(dir, e.name))
      } else if (e.isFile()) {
        const full = join(dir, e.name)
        if (/\.(log|ldb|blob)$/i.test(e.name)) continue
        // damaged copies may hold removed secrets; temp files are leftovers
        if (/\.json\.corrupt-|\.tmp$/i.test(e.name)) continue
        try {
          if (statSync(full).size <= MAX_FILE) out.push(full)
        } catch {
          /* skip unreadable */
        }
      }
    }
  }
  rec(root)
  return out
}

export function setupBackup(getWindow: () => BrowserWindow | null): () => void {
  const userData = app.getPath('userData')

  const collect = (): BkItem[] => {
    const base = resolve(userData)
    return walk(userData).map((full) => {
      let bytes = 0
      try {
        bytes = statSync(full).size
      } catch {
        /* 0 */
      }
      return { path: relative(base, full).split(sep).join('/'), bytes }
    })
  }

  ipcMain.handle(BK.info, (): BkInfo => {
    const items = collect().sort((a, b) => b.bytes - a.bytes)
    return { fileCount: items.length, totalBytes: items.reduce((s, i) => s + i.bytes, 0), items: items.slice(0, 60) }
  })

  ipcMain.handle(BK.export, async (): Promise<BkExportResult> => {
    const win = getWindow()
    const stamp = new Date().toISOString().slice(0, 10)
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Exporter la sauvegarde',
      defaultPath: `darling-backup-${stamp}.${BACKUP_EXT}`,
      filters: [{ name: 'Darling backup', extensions: [BACKUP_EXT] }]
    })
    if (res.canceled || !res.filePath) return { ok: false, cancelled: true }

    const base = resolve(userData)
    const files: BackupFile[] = []
    let total = 0
    for (const full of walk(userData)) {
      try {
        const buf = readFileSync(full)
        total += buf.length
        if (total > MAX_TOTAL) {
          flog.warn('sauvegarde tronquée : limite de taille atteinte')
          break
        }
        files.push({ path: relative(base, full).split(sep).join('/'), data: buf.toString('base64') })
      } catch {
        /* skip */
      }
    }
    const doc: BackupDoc = {
      magic: 'darling-backup',
      version: BACKUP_VERSION,
      createdAt: Date.now(),
      app: app.getVersion(),
      files
    }
    try {
      writeFileSync(res.filePath, JSON.stringify(doc), 'utf8')
      flog.info(`sauvegarde exportée : ${files.length} fichier(s) → ${res.filePath}`)
      return { ok: true, path: res.filePath, count: files.length }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BK.import, async (): Promise<BkImportResult> => {
    const win = getWindow()
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Restaurer une sauvegarde',
      properties: ['openFile'],
      filters: [{ name: 'Darling backup', extensions: [BACKUP_EXT, 'json'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, cancelled: true }

    let doc: BackupDoc
    try {
      doc = JSON.parse(readFileSync(res.filePaths[0], 'utf8')) as BackupDoc
    } catch (e) {
      return { ok: false, error: `fichier illisible : ${(e as Error).message}` }
    }
    if (doc.magic !== 'darling-backup' || !Array.isArray(doc.files)) {
      return { ok: false, error: 'fichier de sauvegarde invalide' }
    }

    const base = resolve(userData)
    let restored = 0
    for (const f of doc.files) {
      if (typeof f.path !== 'string' || typeof f.data !== 'string') continue
      const dest = resolve(join(userData, f.path))
      // safety: never write outside userData
      if (dest !== base && !dest.startsWith(base + sep)) continue
      try {
        mkdirSync(dirname(dest), { recursive: true })
        let data: string | Buffer = Buffer.from(f.data, 'base64')
        // An older phone link would replay old commands: pair again instead.
        if (dest === resolve(userData, 'link', 'store.json')) data = linkSettingsOnly(data.toString('utf8')) ?? data
        writeFileAtomic(dest, data)
        restored++
      } catch {
        /* skip one bad file */
      }
    }
    flog.info(`sauvegarde restaurée : ${restored}/${doc.files.length} fichier(s)`)
    return { ok: true, restored }
  })

  return () => {
    ipcMain.removeHandler(BK.info)
    ipcMain.removeHandler(BK.export)
    ipcMain.removeHandler(BK.import)
  }
}
