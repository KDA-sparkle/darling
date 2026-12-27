import { closeSync, constants, copyFileSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { VaultName, VaultProblem } from '@shared/ipc'
import { moduleLog } from './logging'

// Disk access shared by the two token vaults (accounts and bots). A vault file
// that exists but cannot be read is never taken for empty nor silently replaced.
// Nothing read from a vault goes into a log, an error or a problem report.

const flog = moduleLog('vault')
const problems: VaultProblem[] = []
const listeners = new Set<(p: VaultProblem) => void>()
let problemSeq = 0

export const vaultProblems = (): VaultProblem[] => [...problems]

export function onVaultProblem(cb: (p: VaultProblem) => void): void {
  listeners.add(cb)
}

const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? 'ERR'

// A short lock (antivirus, indexer) is worth a few retries; the calls are
// synchronous, so one operation never waits longer than this in total.
const RETRY_BUDGET_MS = 250
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES'])

interface Budget {
  left: number
}

function retry<R>(fn: () => R, budget: Budget): R {
  for (let wait = 10; ; wait *= 2) {
    try {
      return fn()
    } catch (e) {
      if (!LOCKED.has(codeOf(e)) || budget.left <= 0) throw e
      const ms = Math.min(wait, budget.left)
      budget.left -= ms
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    }
  }
}

/** Temp file in the same folder, flushed, then renamed over the target. */
export function writeFileAtomic(path: string, data: string | Buffer, budget: Budget = { left: RETRY_BUDGET_MS }): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  try {
    const fd = openSync(tmp, 'w', 0o600)
    try {
      writeFileSync(fd, data)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    retry(() => renameSync(tmp, path), budget)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

/** The file's text, or null when there is no file. Any other failure throws. */
function readText(path: string, budget: Budget): string | null {
  try {
    return retry(() => readFileSync(path, 'utf8'), budget)
  } catch (e) {
    if (codeOf(e) === 'ENOENT') return null
    throw e
  }
}

// Every format the app ever wrote has at least these two.
const isEntry = (e: unknown): boolean => {
  const x = e as { id?: unknown; enc?: unknown } | null
  return typeof x?.id === 'string' && !!x.id && typeof x.enc === 'string' && !!x.enc
}

function parseArray(text: string): unknown[] | null {
  try {
    const raw: unknown = JSON.parse(text)
    return Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

/** The entries, or null if the file or any one of them is damaged. */
function parseList<T>(text: string): T[] | null {
  const raw = parseArray(text)
  return raw && raw.every(isEntry) ? (raw as T[]) : null
}

const MAX_COPIES = 3
const MAX_COPY_AGE_MS = 30 * 24 * 3_600_000
const copyPrefix = (path: string): string => `${basename(path)}.corrupt-`

/** Keeps a timestamped copy of a damaged file, never over an earlier one. */
function setAside(path: string, source: string): string {
  const dir = dirname(path)
  const prefix = copyPrefix(path)
  const bytes = readFileSync(source)
  const same = readdirSync(dir).find((f) => f.startsWith(prefix) && readFileSync(join(dir, f)).equals(bytes))
  if (same) return same
  const stamp = prefix + new Date().toISOString().replace(/[:.]/g, '-')
  for (let i = 0; ; i++) {
    const name = i ? `${stamp}-${i}` : stamp
    try {
      copyFileSync(source, join(dir, name), constants.COPYFILE_EXCL)
      return name
    } catch (e) {
      if (codeOf(e) !== 'EEXIST') throw e
    }
  }
}

// At most MAX_COPIES, none older than MAX_COPY_AGE_MS. While the vault is not
// readable again, the newest one stays whatever its age.
function pruneCopies(path: string, healthy: boolean): void {
  try {
    const dir = dirname(path)
    const prefix = copyPrefix(path)
    const names = readdirSync(dir)
      .filter((f) => f.startsWith(prefix))
      .sort()
      .reverse()
    names.forEach((name, i) => {
      const at = Date.parse(name.slice(prefix.length, prefix.length + 24).replace(/T(\d\d)-(\d\d)-(\d\d)-/, 'T$1:$2:$3.'))
      if ((i >= MAX_COPIES || Date.now() - at > MAX_COPY_AGE_MS) && (healthy || i > 0)) rmSync(join(dir, name), { force: true })
    })
  } catch {
    /* retried at the next launch */
  }
}

/** Temp files left behind by a crash in the middle of a write. */
function removeOrphans(path: string): void {
  try {
    const dir = dirname(path)
    const prefix = `${basename(path)}.`
    for (const f of readdirSync(dir)) {
      if (f.startsWith(prefix) && /\.\d+\.tmp$/.test(f)) rmSync(join(dir, f), { force: true })
    }
  } catch {
    /* no folder yet, or locked: harmless */
  }
}

export interface VaultFile<T> {
  /** For display and lookups: never throws, falls back to the last good read. */
  read(): T[]
  /** Before any change: throws rather than let an unreadable vault be replaced.
   *  `quiet` for automatic work: the user changed nothing that could be lost. */
  open(quiet?: boolean): T[]
  write(list: T[], quiet?: boolean): void
  /** Reports a change that could not be saved. */
  failed(): void
}

// A .bak that cannot be written is tried again by reads only this often.
const BAK_RETRY_MS = 30_000

export function vaultFile<T>(path: string, vault: VaultName): VaultFile<T> {
  const bak = `${path}.bak`
  // What read() serves when the file cannot be used.
  let lastGood: string | null = null
  // What the .bak is known to hold.
  let mirrored: string | null = null
  let bakLate = false
  let bakRetryAt = 0
  let cleaned = false
  let pruned = false
  // After a failed read, the next displays do not wait on the lock again.
  let degraded = false
  let budget: Budget = { left: RETRY_BUDGET_MS }
  const seen = new Set<string>()

  // Read problems are told once until the vault is healthy again; a change that
  // could not be saved is told every time.
  const report = (kind: VaultProblem['kind'], copy?: string): void => {
    if (kind !== 'write' && kind !== 'backup') {
      const key = `${kind}:${copy ?? ''}`
      if (seen.has(key)) return
      seen.add(key)
    }
    const p: VaultProblem = { id: ++problemSeq, vault, kind, copy }
    problems.push(p)
    if (problems.length > 50) problems.shift()
    flog.warn(`coffre ${vault} : ${kind}`)
    for (const l of listeners) l(p)
  }

  // The .bak holds the latest valid content, so a removed token does not linger:
  // until a copy succeeds, every later read tries again.
  // A read never waits for the .bak; a save gets the full retries.
  const mirror = (text: string, saving: boolean): void => {
    if (!saving && Date.now() < bakRetryAt) return
    try {
      writeFileAtomic(bak, text, saving ? budget : { left: 0 })
      mirrored = text
      bakLate = false
      bakRetryAt = 0
    } catch (e) {
      mirrored = null
      bakRetryAt = Date.now() + BAK_RETRY_MS
      flog.warn(`coffre ${vault} : copie .bak non écrite (${codeOf(e)})`)
      if (saving || !bakLate) report('backup')
      bakLate = true
    }
  }

  const unreadable = (e: unknown): Error => {
    report('unreadable')
    return new Error(`vault-unreadable (${codeOf(e)})`)
  }

  const readBak = (): string | null => {
    try {
      return readText(bak, budget)
    } catch (e) {
      throw unreadable(e)
    }
  }

  /** Puts the .bak back in place; if that fails it is still served, read-only. */
  const restore = (saved: string, copy?: string): void => {
    lastGood = saved
    try {
      writeFileAtomic(path, saved, budget)
    } catch (e) {
      report('restore', copy)
      throw new Error(`vault-restore-failed (${codeOf(e)})`)
    }
    mirrored = saved
  }

  const load = (): T[] => {
    if (!cleaned) {
      cleaned = true
      removeOrphans(path)
    }
    let text: string | null
    try {
      text = readText(path, budget)
    } catch (e) {
      const error = unreadable(e)
      if (lastGood === null) {
        const saved = readBak()
        if (saved !== null && parseList(saved)) lastGood = saved
      }
      throw error
    }

    const list = text === null ? null : parseList<T>(text)
    if (text !== null && list) {
      if (mirrored !== text) mirror(text, false)
      lastGood = text
      seen.clear()
      if (!pruned) pruneCopies(path, true)
      pruned = true
      return list
    }

    if (text === null) {
      const saved = readBak()
      // Only the absence of both files is an empty vault.
      if (saved === null) {
        lastGood = '[]'
        if (!pruned) pruneCopies(path, true)
        pruned = true
        return []
      }
      const restored = parseList<T>(saved)
      if (!restored) {
        let copy: string
        try {
          copy = setAside(path, bak)
        } catch (e) {
          throw unreadable(e)
        }
        report('corrupt', copy)
        throw new Error('vault-corrupt')
      }
      restore(saved)
      if (restored.length) report('restored')
      return restored
    }

    let copy: string
    try {
      copy = setAside(path, path)
    } catch (e) {
      throw unreadable(e)
    }
    pruned = false
    pruneCopies(path, false)
    const saved = readBak()
    const restored = saved === null ? null : parseList<T>(saved)
    if (saved === null || !restored) {
      // Without a backup, the intact entries stay usable but nothing is written.
      lastGood ??= JSON.stringify((parseArray(text) ?? []).filter(isEntry))
      report('corrupt', copy)
      throw new Error('vault-corrupt')
    }
    restore(saved, copy)
    report('restored', copy)
    return restored
  }

  return {
    read() {
      budget = { left: degraded ? 0 : RETRY_BUDGET_MS }
      try {
        const list = load()
        degraded = false
        return list
      } catch {
        degraded = true
        return parseList<T>(lastGood ?? '[]') ?? []
      }
    },
    failed: () => report('write'),
    open(quiet) {
      budget = { left: RETRY_BUDGET_MS }
      try {
        return load()
      } catch (e) {
        if (!quiet) report('write')
        throw e
      }
    },
    write(list, quiet) {
      const text = JSON.stringify(list, null, 2)
      try {
        writeFileAtomic(path, text, budget)
      } catch (e) {
        if (!quiet) report('write')
        throw new Error(`vault-write-failed (${codeOf(e)})`)
      }
      lastGood = text
      mirror(text, true)
    }
  }
}
