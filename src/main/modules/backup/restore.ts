import { existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { parseObject, writeFileAtomic } from '../../vaultFile'
import type { Restored } from './secrets'

// A restore is all or nothing. Each file is copied and noted in a journal before
// it is replaced: a failure puts them back at once, an interruption at the next
// launch. A file is put back only while it still holds exactly what the restore
// wrote, so a later change of the user is never overwritten.

export const UNDO_DIR = 'import-undo'
// the copies of the last restore stay this long, as a way back
const KEEP_MS = 30 * 24 * 3_600_000

interface Entry {
  rel: string
  existed: boolean
  /** Hash of what the restore wrote. */
  to: string
}

const journalOf = (userData: string): string => join(userData, UNDO_DIR, 'pending.json')
const copyOf = (userData: string, rel: string): string => join(userData, UNDO_DIR, 'files', rel)
const hash = (data: Buffer): string => createHash('sha256').update(data).digest('hex')
const current = (path: string): Buffer | null => (existsSync(path) ? readFileSync(path) : null)

/** Removes the copies of an old restore: they may hold accounts removed since. */
function expire(userData: string): void {
  const done = join(userData, UNDO_DIR, 'done.json')
  const folder = join(userData, UNDO_DIR)
  try {
    const age = Date.now() - statSync(existsSync(done) ? done : folder).mtimeMs
    if (age > KEEP_MS) rmSync(folder, { recursive: true, force: true })
  } catch {
    /* nothing to remove, or retried at the next launch */
  }
}

export interface Recovery {
  /** Could not be put back (locked): tried again at the next launch. */
  left: string[]
  /** Changed since the restore wrote it: left as it is. */
  kept: string[]
}

/** Puts back what an unfinished restore replaced, and tells what it could not. */
export function recoverImport(userData: string): Recovery {
  const journal = journalOf(userData)
  if (!existsSync(journal)) {
    expire(userData)
    return { left: [], kept: [] }
  }
  // written atomically: an unreadable journal means nothing was replaced yet
  const list = parseObject<{ files: Entry[] }>(readFileSync(journal, 'utf8'), (o) => Array.isArray(o.files))
  let left = list?.files ?? []
  const kept: string[] = []
  for (const entry of [...left].reverse()) {
    const dest = join(userData, entry.rel)
    try {
      const now = current(dest)
      // anything else is the original, or a newer change: both stay
      if (now && hash(now) === entry.to) {
        if (entry.existed) writeFileAtomic(dest, readFileSync(copyOf(userData, entry.rel)))
        else rmSync(dest, { force: true })
      } else if (entry.existed ? !now?.equals(readFileSync(copyOf(userData, entry.rel))) : now !== null) {
        kept.push(entry.rel)
      }
      left = left.filter((e) => e !== entry)
      writeFileAtomic(journal, JSON.stringify({ files: left }))
    } catch {
      /* locked: tried again at the next launch */
    }
  }
  if (!left.length) rmSync(journal, { force: true })
  return { left: left.map((e) => e.rel), kept }
}

export function applyImport(userData: string, files: Restored[]): number {
  if (recoverImport(userData).left.length) throw new Error('restauration précédente pas encore annulée : redémarre Darling')
  rmSync(join(userData, UNDO_DIR), { recursive: true, force: true })
  const journal: Entry[] = []
  try {
    for (const { rel, data } of files) {
      const dest = join(userData, rel)
      const before = current(dest)
      if (before?.equals(data)) continue
      if (before) writeFileAtomic(copyOf(userData, rel), before)
      journal.push({ rel, existed: before !== null, to: hash(data) })
      writeFileAtomic(journalOf(userData), JSON.stringify({ files: journal }))
      writeFileAtomic(dest, data)
    }
    if (journal.length) renameSync(journalOf(userData), join(userData, UNDO_DIR, 'done.json'))
    return journal.length
  } catch (e) {
    if (recoverImport(userData).left.length) throw new Error(`${(e as Error).message} ; certains fichiers seront remis au prochain démarrage`)
    throw new Error(`${(e as Error).message} ; rien n’a changé`)
  }
}
