import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { DS, type DsMatch, type DsResult, type DsSearchOptions } from '@shared/dbsearch'

const MAX_FILE_BYTES = 25 * 1024 * 1024 // skip files bigger than 25 MB
const DEFAULT_MAX_RESULTS = 5000
const PROGRESS_EVERY = 40
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '$RECYCLE.BIN', 'System Volume Information'])

const sleep0 = (): Promise<void> => new Promise((r) => setImmediate(r))

export function setupDbSearch(getWindow: () => BrowserWindow | null): () => void {
  let cancelFlag = false
  let running = false

  const emitProgress = (scanned: number, matches: number, current: string): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(DS.progress, { scanned, matches, current })
  }

  ipcMain.handle(DS.pickFolder, async (): Promise<string | null> => {
    const win = getWindow()
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Choisir un dossier à fouiller',
      properties: ['openDirectory']
    })
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0]
  })

  ipcMain.handle(DS.cancel, () => {
    cancelFlag = true
  })

  ipcMain.handle(DS.search, async (_e, opts: DsSearchOptions): Promise<DsResult> => {
    const started = Date.now()
    const term = (opts.term ?? '').trim()
    const maxResults = opts.maxResults && opts.maxResults > 0 ? opts.maxResults : DEFAULT_MAX_RESULTS
    const matches: DsMatch[] = []
    let scanned = 0
    let truncated = false

    if (!term || !opts.folder) {
      return { matches, filesScanned: 0, truncated: false, tookMs: 0, cancelled: false }
    }
    if (running) return { matches, filesScanned: 0, truncated: false, tookMs: 0, cancelled: true }

    running = true
    cancelFlag = false

    // Build the line matcher.
    const needle = opts.caseSensitive ? term : term.toLowerCase()
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const wordRe = opts.wholeWord
      ? new RegExp(`\\b${escaped}\\b`, opts.caseSensitive ? '' : 'i')
      : null
    const lineHit = (line: string): boolean => {
      if (wordRe) return wordRe.test(line)
      return (opts.caseSensitive ? line : line.toLowerCase()).includes(needle)
    }

    const scanFile = async (path: string): Promise<void> => {
      let size = 0
      try {
        size = (await stat(path)).size
      } catch {
        return
      }
      if (size > MAX_FILE_BYTES) return
      let content: string
      try {
        content = await readFile(path, 'utf8')
      } catch {
        return
      }
      // Skip binaries (null byte heuristic).
      if (content.includes('\u0000')) return
      scanned++
      const lines = content.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        if (lineHit(lines[i])) {
          matches.push({ file: path, line: i + 1, text: lines[i].slice(0, 400).trim() })
          if (matches.length >= maxResults) {
            truncated = true
            return
          }
        }
      }
    }

    const walk = async (dir: string): Promise<void> => {
      if (cancelFlag || truncated) return
      let entries: import('node:fs').Dirent[]
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const ent of entries) {
        if (cancelFlag || truncated) return
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          if (SKIP_DIRS.has(ent.name)) continue
          await walk(full)
        } else if (ent.isFile()) {
          await scanFile(full)
          if (scanned % PROGRESS_EVERY === 0) {
            emitProgress(scanned, matches.length, full)
            await sleep0()
          }
        }
      }
    }

    try {
      await walk(opts.folder)
    } finally {
      running = false
    }
    emitProgress(scanned, matches.length, '')
    return {
      matches,
      filesScanned: scanned,
      truncated,
      tookMs: Date.now() - started,
      cancelled: cancelFlag
    }
  })

  return () => {
    ipcMain.removeHandler(DS.pickFolder)
    ipcMain.removeHandler(DS.search)
    ipcMain.removeHandler(DS.cancel)
  }
}
