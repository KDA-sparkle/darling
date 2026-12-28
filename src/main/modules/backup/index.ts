import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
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
import { sendQueued } from '../notifications'
import { writeFileAtomic, parseObject } from '../../vaultFile'
import { linkSettingsOnly } from '../link/store'
import { translate } from '@shared/i18n'
import { readSettings } from '../../store'
import { keyOnDisk, reseal, type Restored } from './secrets'
import { FOLDERS, isBackupFile } from './manifest'
import { applyImport, type Recovery } from './restore'

const flog = moduleLog('backup')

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

// What proves who this machine is to the registry (admin calls send installId):
// it never leaves in a backup and no backup can set it.
const LOCAL_KEYS = ['installId', 'ownerKnown', 'logoutPending', 'installBanned', 'installIdNew']

/** settings.json with this machine's keys (`local`) or none; null if unreadable. */
function settingsFor(data: Buffer, local: Record<string, unknown>): Buffer | null {
  const doc = parseObject<Record<string, unknown>>(data.toString('utf8'))
  if (!doc) return null
  for (const k of LOCAL_KEYS) {
    delete doc[k]
    if (k in local) doc[k] = local[k]
  }
  return Buffer.from(JSON.stringify(doc, null, 2), 'utf8')
}
/**
 * The modules still running hold the old data and would write it back: tell the
 * user with a blocking box (no timer or message runs behind it), then end the
 * process there and start again. app.exit() (which process.exit is, here) is not
 * enough: queued messages and due timers still run while Electron closes, and
 * they write. The kill leaves nothing behind to run.
 */
function restartNow(win: BrowserWindow | null, count: number, beforeKill: () => void): void {
  const lang = readSettings().lang
  // the kill runs no quit handler; before the box, so the toast has time to leave
  sendQueued()
  dialog.showMessageBoxSync(win ?? undefined!, {
    type: 'info',
    title: translate(lang, 'bk.restored.title'),
    message: translate(lang, 'bk.restored.title'),
    detail: translate(lang, 'bk.restored.detail', { n: count }),
    buttons: ['OK'],
    noLink: true
  })
  // an app started hidden with Windows must come back with its window
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') })
  beforeKill()
  process.kill(process.pid, 'SIGKILL')
}

/** Asks before restoring secrets this PC cannot read. Cancel is the default. */
async function restoreAnyway(win: BrowserWindow | null): Promise<boolean> {
  const lang = readSettings().lang
  const { response } = await dialog.showMessageBox(win ?? undefined!, {
    type: 'warning',
    title: translate(lang, 'bk.foreign.title'),
    message: translate(lang, 'bk.foreign.title'),
    detail: translate(lang, 'bk.foreign.detail'),
    buttons: [translate(lang, 'bk.cancel'), translate(lang, 'bk.foreign.continue')],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  return response === 1
}

function readLocal(path: string): Record<string, unknown> {
  try {
    return parseObject<Record<string, unknown>>(readFileSync(path, 'utf8')) ?? {}
  } catch {
    return {}
  }
}

/** Darling's own files in userData, plus "Local State" for the backup's key. */
function ownFiles(userData: string): string[] {
  const out: string[] = []
  const rec = (rel: string): void => {
    let entries
    try {
      entries = readdirSync(join(userData, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const child = `${rel}/${e.name}`
      if (e.isDirectory()) rec(child)
      else if (e.isFile() && isBackupFile(child)) out.push(child)
    }
  }
  FOLDERS.forEach(rec)
  if (existsSync(join(userData, 'Local State'))) out.push('Local State')
  // what a restore cannot do without goes first, pictures last: the size limit cuts those
  const rank = (rel: string): number =>
    rel === 'Local State' ? 0 : /^(data|bots)\//i.test(rel) ? 1 : /\.(png|jpe?g|gif|webp)$|^activity\/assets\//i.test(rel) ? 3 : 2
  return out.sort((a, b) => rank(a) - rank(b))
}

// a backup without one of these, when the install has it, is not a backup
const ESSENTIAL = ['Local State', 'data/settings.json', 'data/vault.json', 'bots/vault.json']

/** Tells that a restore cut short could not be fully undone. */
export async function warnRecovery({ left, kept }: Recovery): Promise<void> {
  if (!left.length && !kept.length) return
  const lang = readSettings().lang
  const list = (files: string[]): string => files.slice(0, 12).join(', ') + (files.length > 12 ? '…' : '')
  await dialog.showMessageBox({
    type: 'warning',
    title: translate(lang, 'bk.recovery.title'),
    message: translate(lang, 'bk.recovery.title'),
    detail: [
      left.length ? translate(lang, 'bk.recovery.left', { files: list(left) }) : '',
      kept.length ? translate(lang, 'bk.recovery.kept', { files: list(kept) }) : '',
      translate(lang, 'bk.recovery.copies')
    ]
      .filter(Boolean)
      .join('\n\n'),
    buttons: ['OK'],
    noLink: true
  })
}

export function setupBackup(getWindow: () => BrowserWindow | null, beforeKill: () => void = () => {}): () => void {
  const userData = app.getPath('userData')
  const settingsFile = resolve(userData, 'data', 'settings.json')
  // Windows paths ignore case: a backup naming 'Data/Settings.json' is the same file
  // its .bak holds the same keys
  const isSettings = (path: string): boolean =>
    [settingsFile, `${settingsFile}.bak`].some((p) => p.toLowerCase() === path.toLowerCase())

  const collect = (): BkItem[] =>
    ownFiles(userData).map((path) => {
      let bytes = 0
      try {
        bytes = statSync(join(userData, path)).size
      } catch {
        /* 0 */
      }
      return { path, bytes }
    })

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

    // without its key on disk, a backup's secrets could not be read anywhere else
    const sealed = ownFiles(userData).some((rel) => {
      try {
        return readFileSync(join(userData, rel)).includes('djEw')
      } catch {
        return false
      }
    })
    if (sealed && !(await keyOnDisk(userData))) return { ok: false, error: translate(readSettings().lang, 'bk.noKeyYet') }

    const files: BackupFile[] = []
    const missing: string[] = []
    let total = 0
    for (const rel of ownFiles(userData)) {
      try {
        const full = resolve(userData, rel)
        const raw = statSync(full).size <= MAX_FILE ? readFileSync(full) : null
        const buf = raw && isSettings(full) ? settingsFor(raw, {}) : raw
        // too big, unreadable settings or over the total: the others still go
        if (!buf || total + buf.length > MAX_TOTAL) {
          missing.push(rel)
          continue
        }
        total += buf.length
        files.push({ path: rel, data: buf.toString('base64') })
      } catch {
        missing.push(rel)
      }
    }
    if (missing.length) flog.warn(`sauvegarde : non inclus : ${missing.join(', ')}`)
    const lost = ESSENTIAL.filter(
      (rel) => (rel === 'Local State' ? sealed : existsSync(join(userData, rel))) && !files.some((f) => f.path === rel)
    )
    if (lost.length) return { ok: false, error: translate(readSettings().lang, 'bk.essentialMissing', { files: lost.join(', ') }) }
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
      return { ok: true, path: res.filePath, count: files.length, missing }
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
    const files: Restored[] = []
    let localState: Buffer | undefined
    for (const f of doc.files) {
      if (typeof f.path !== 'string' || typeof f.data !== 'string') continue
      const dest = resolve(join(userData, f.path))
      // safety: never write outside userData
      if (dest === base || !dest.startsWith(base + sep)) continue
      const rel = relative(base, dest).split(sep).join('/')
      const low = rel.toLowerCase()
      // read for its key, never restored: this install keeps its own
      if (low === 'local state') {
        localState = Buffer.from(f.data, 'base64')
        continue
      }
      // older backups also hold Chromium's files; a crafted one, other names
      if (!isBackupFile(f.path.replace(/\\/g, '/')) || !isBackupFile(rel)) continue
      let data: Buffer = Buffer.from(f.data, 'base64')
      // An older phone link would replay old commands: pair again instead.
      if (low === 'link/store.json' || low === 'link/store.json.bak') {
        const kept = linkSettingsOnly(data.toString('utf8'))
        if (kept !== null) data = Buffer.from(kept, 'utf8')
      }
      files.push({ rel, data })
    }

    const nothing = (): BkImportResult => ({ ok: false, error: translate(readSettings().lang, 'bk.nothingValid') })
    if (!files.length) return nothing()

    try {
      // secrets are sealed with this install's key: killed before Chromium saved it,
      // a new install would make another one at restart and lose them all
      if (files.some((f) => f.data.includes('djEw')) && !(await keyOnDisk(userData))) {
        return { ok: false, error: translate(readSettings().lang, 'bk.noKeyImport') }
      }
      const foreign = await reseal(files, localState)
      if (foreign.size && !(await restoreAnyway(win))) return { ok: false, cancelled: true }

      // read the local keys last: the user may have taken a while to answer
      const planned = files.flatMap((f) => {
        const dest = join(userData, f.rel)
        if (!isSettings(resolve(dest))) return [f]
        const data = settingsFor(f.data, readLocal(dest))
        return data ? [{ rel: f.rel, data }] : []
      })
      if (!planned.length) return nothing()
      const changed = applyImport(userData, planned)
      flog.info(`sauvegarde restaurée : ${changed} fichier(s) remplacé(s) sur ${planned.length}`)
      restartNow(win, planned.length, beforeKill)
      return { ok: true, restored: planned.length }
    } catch (e) {
      flog.error(`restauration annulée : ${(e as Error).message}`)
      return { ok: false, error: `restauration annulée : ${(e as Error).message}` }
    }
  })

  return () => {
    ipcMain.removeHandler(BK.info)
    ipcMain.removeHandler(BK.export)
    ipcMain.removeHandler(BK.import)
  }
}
