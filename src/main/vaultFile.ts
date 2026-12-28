import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { VaultName, VaultProblem } from '@shared/ipc'
import { moduleLog } from './logging'

// Disk access shared by the token vaults and the other files holding secrets. A
// file that exists but cannot be read is never taken for empty nor silently replaced.
// Nothing read from a vault goes into a log, an error or a problem report.

const flog = moduleLog('vault')
// Open problems only, with the file each one is about. None leaves unsettled.
const problems: { path: string; p: VaultProblem }[] = []
const listeners = new Set<(p: VaultProblem) => void>()
let problemSeq = 0

export const vaultProblems = (): VaultProblem[] => problems.map((x) => x.p)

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

/** Tells the user about a protected file (also shown after a late subscription). */
export function reportProblem(name: string, kind: VaultProblem['kind'], path: string, copy?: string): void {
  const p: VaultProblem = { id: ++problemSeq, vault: name, kind, base: `${basename(dirname(path))}/${basename(path)}`, copy }
  // the same problem on the same file replaces its older entry
  const same = problems.findIndex((x) => x.path === path && x.p.kind === kind && x.p.copy === copy)
  if (same >= 0) problems.splice(same, 1)
  problems.push({ path, p })
  flog.warn(`fichier ${name} : ${kind}`)
  for (const l of listeners) l(p)
}

/** Declares the problems of these kinds on this file solved. */
export function settleProblems(path: string, kinds: VaultProblem['kind'][]): void {
  for (let i = problems.length - 1; i >= 0; i--) {
    const { p } = problems[i]
    if (problems[i].path !== path || !kinds.includes(p.kind)) continue
    problems.splice(i, 1)
    for (const l of listeners) l({ ...p, settled: true })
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
export const isEntry = (e: unknown): boolean => {
  const x = e as { id?: unknown; enc?: unknown } | null
  return typeof x?.id === 'string' && !!x.id && typeof x.enc === 'string' && !!x.enc
}

export function parseArray(text: string): unknown[] | null {
  try {
    const raw: unknown = JSON.parse(text)
    return Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

/** The entries, or null if the file or any one of them is damaged. */
export function parseList<T>(text: string): T[] | null {
  const raw = parseArray(text)
  return raw && raw.every(isEntry) ? (raw as T[]) : null
}

const MAX_COPIES = 3
const MAX_COPY_AGE_MS = 30 * 24 * 3_600_000
const copyPrefix = (path: string): string => `${basename(path)}.corrupt-`

/** Keeps a timestamped copy of a damaged file, never over an earlier one. */
function setAside(path: string, source: string, redact?: (bytes: Buffer) => Buffer): string {
  const dir = dirname(path)
  const prefix = copyPrefix(path)
  const raw = readFileSync(source)
  const bytes = redact ? redact(raw) : raw
  const same = readdirSync(dir).find((f) => f.startsWith(prefix) && readFileSync(join(dir, f)).equals(bytes))
  if (same) return same
  const stamp = prefix + new Date().toISOString().replace(/[:.]/g, '-')
  for (let i = 0; ; i++) {
    const name = i ? `${stamp}-${i}` : stamp
    try {
      writeFileSync(join(dir, name), bytes, { flag: 'wx', mode: 0o600 })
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

export interface GuardedFile<D> {
  /** For display and lookups: never throws, falls back to the last good read. */
  read(): D
  /** Before any change: throws rather than let an unreadable file be replaced.
   *  `quiet` for automatic work: the user changed nothing that could be lost. */
  open(quiet?: boolean): D
  write(doc: D, quiet?: boolean): void
  /** Reports a change that could not be saved. */
  failed(): void
}

export type VaultFile<T> = GuardedFile<T[]>

export interface FileRules<D> {
  /** Names the file in problem reports: a vault, or a module id. */
  name: string
  /** The document, or null when the text is damaged. */
  parse(text: string): D | null
  empty(): D
  /** What stays usable for display from a damaged file without a .bak. */
  salvage?(text: string): D | null
  serialize?(doc: D): string
  /** What the .bak may hold for this content; null to write no .bak at all. */
  bakOf?(text: string): string | null
  /** Strips what must not be duplicated into a .corrupt-* copy. */
  redact?(bytes: Buffer): Buffer
  /** Vaults tell every failed save; other files tell it once until a save works. */
  every?: boolean
  /** Total wait on a locked file, in ms. */
  retryMs?: number
}

// A .bak that cannot be written is tried again by reads only this often.
const BAK_RETRY_MS = 30_000

export function vaultFile<T>(path: string, vault: VaultName): VaultFile<T> {
  return guardedFile<T[]>(path, {
    name: vault,
    parse: parseList,
    empty: () => [],
    salvage: (text) => (parseArray(text) ?? []).filter(isEntry) as T[],
    every: true
  })
}

export function guardedFile<D>(path: string, rules: FileRules<D>): GuardedFile<D> {
  const name = rules.name
  const patience = rules.retryMs ?? RETRY_BUDGET_MS
  const bak = `${path}.bak`
  const serialize = rules.serialize ?? ((doc: D): string => JSON.stringify(doc, null, 2))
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
  let budget: Budget = { left: patience }
  const seen = new Set<string>()
  // Failures already told since the last save that worked.
  const streak = new Set<string>()

  // Solved ones are told again if they come back.
  const settle = (...kinds: VaultProblem['kind'][]): void => {
    for (const kind of kinds) {
      streak.delete(kind)
      for (const key of seen) if (key.startsWith(`${kind}:`)) seen.delete(key)
    }
    settleProblems(path, kinds)
  }

  // Read problems are told once until the file is healthy again.
  const report = (kind: VaultProblem['kind'], copy?: string): void => {
    if (kind !== 'write' && kind !== 'backup') {
      const key = `${kind}:${copy ?? ''}`
      if (seen.has(key)) return
      seen.add(key)
    } else if (!rules.every) {
      if (streak.has(kind)) return
      streak.add(kind)
    }
    reportProblem(name, kind, path, copy)
  }

  // The .bak holds the latest valid content, so a removed token does not linger:
  // until a copy succeeds, every later read tries again.
  // A read never waits for the .bak; a save gets the full retries.
  const mirror = (content: string, saving: boolean): void => {
    const text = rules.bakOf ? rules.bakOf(content) : content
    if (text === null || (!saving && Date.now() < bakRetryAt)) return
    // Nothing new for the .bak (only counters moved, for the phone link).
    if (!rules.every && text === mirrored) return
    try {
      writeFileAtomic(bak, text, saving ? budget : { left: 0 })
      mirrored = text
      bakLate = false
      bakRetryAt = 0
      settle('backup')
    } catch (e) {
      mirrored = null
      bakRetryAt = Date.now() + BAK_RETRY_MS
      flog.warn(`fichier ${name} : copie .bak non écrite (${codeOf(e)})`)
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
    settle('restore')
  }

  const load = (): D => {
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
        if (saved !== null && rules.parse(saved) !== null) lastGood = saved
      }
      throw error
    }

    const doc = text === null ? null : rules.parse(text)
    if (text !== null && doc !== null) {
      if (mirrored !== text) mirror(text, false)
      lastGood = text
      seen.clear()
      settle('restore')
      if (!pruned) pruneCopies(path, true)
      pruned = true
      return doc
    }

    if (text === null) {
      const saved = readBak()
      // Only the absence of both files is an empty vault.
      if (saved === null) {
        lastGood = null
        if (!pruned) pruneCopies(path, true)
        pruned = true
        return rules.empty()
      }
      const restored = rules.parse(saved)
      if (restored === null) {
        let copy: string
        try {
          copy = setAside(path, bak, rules.redact)
        } catch (e) {
          throw unreadable(e)
        }
        report('corrupt', copy)
        throw new Error('vault-corrupt')
      }
      restore(saved)
      if (!Array.isArray(restored) || restored.length) report('restored')
      return restored
    }

    let copy: string
    try {
      copy = setAside(path, path, rules.redact)
    } catch (e) {
      throw unreadable(e)
    }
    pruned = false
    pruneCopies(path, false)
    const saved = readBak()
    const restored = saved === null ? null : rules.parse(saved)
    if (saved === null || restored === null) {
      // Without a backup, the intact entries stay usable but nothing is written.
      const usable = lastGood === null ? rules.salvage?.(text) : null
      if (usable) lastGood = serialize(usable)
      report('corrupt', copy)
      throw new Error('vault-corrupt')
    }
    restore(saved, copy)
    report('restored', copy)
    return restored
  }

  const fallback = (): D => (lastGood === null ? null : rules.parse(lastGood)) ?? rules.empty()

  return {
    read() {
      budget = { left: degraded ? 0 : patience }
      try {
        const doc = load()
        degraded = false
        return doc
      } catch {
        degraded = true
        return fallback()
      }
    },
    failed: () => report('write'),
    open(quiet) {
      // A file saved often does not wait again on a lock that just beat it.
      budget = { left: degraded && !rules.every ? 0 : patience }
      try {
        const doc = load()
        degraded = false
        return doc
      } catch (e) {
        degraded = true
        if (!quiet) report('write')
        throw e
      }
    },
    write(doc, quiet) {
      const text = serialize(doc)
      // open() just read the file: saving the same content again is wasted work.
      // already on disk: nothing is left unsaved
      if (!rules.every && text === lastGood) return settle('write')
      try {
        writeFileAtomic(path, text, budget)
      } catch (e) {
        degraded = true
        if (!quiet) report('write')
        throw new Error(`vault-write-failed (${codeOf(e)})`)
      }
      streak.clear()
      lastGood = text
      // only a file that was saved proves the module can save again
      settle('write', 'unreadable', 'restore')
      mirror(text, true)
    }
  }
}

/** A JSON object accepted by `ok`, or null. */
export function parseObject<D>(text: string, ok: (o: Record<string, unknown>) => boolean = () => true): D | null {
  try {
    const raw: unknown = JSON.parse(text)
    return raw && typeof raw === 'object' && !Array.isArray(raw) && ok(raw as Record<string, unknown>) ? (raw as D) : null
  } catch {
    return null
  }
}

/** For a module that loads its file once and saves its whole memory: after a
 *  failed load nothing is saved, so defaults never replace what is on disk. */
export function documentFile<D>(path: string, rules: FileRules<D>): { load(): D; save(doc: D, quiet?: boolean): boolean } {
  const file = guardedFile(path, rules)
  let loaded = false
  return {
    load() {
      try {
        const doc = file.open(true)
        loaded = true
        return doc
      } catch {
        return file.read()
      }
    },
    save(doc, quiet) {
      if (!loaded) {
        if (!quiet) file.failed()
        return false
      }
      try {
        file.open(quiet)
        file.write(doc, quiet)
        return true
      } catch {
        return false
      }
    }
  }
}
