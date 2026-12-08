import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { z } from 'zod'

/**
 * Validated JSON file store. Writes are atomic (temp file + rename) so a crash
 * never leaves a half-written file. A file that fails validation is moved aside
 * as `<name>.corrupt-<timestamp>.json` instead of being overwritten silently.
 *
 * Kept free of Electron imports so it can be unit-tested directly.
 */
export class JsonStore<S extends z.ZodType> {
  private value: z.infer<S>
  /** Set when the stored file was unreadable or invalid and defaults were used. */
  readonly loadWarning: string | null = null

  constructor(
    readonly filePath: string,
    private readonly schema: S,
    defaults: () => z.infer<S>,
    migrate: (raw: unknown) => unknown = (r) => r
  ) {
    mkdirSync(dirname(filePath), { recursive: true })
    if (!existsSync(filePath)) {
      this.value = defaults()
      this.write(this.value)
      return
    }
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
      const parsed = schema.safeParse(migrate(raw))
      if (parsed.success) {
        this.value = parsed.data
        return
      }
      this.loadWarning = `Stored data failed validation (${parsed.error.issues.length} issue(s)); a backup was kept and defaults were loaded.`
    } catch (err) {
      this.loadWarning = `Stored data could not be read (${(err as Error).message}); a backup was kept and defaults were loaded.`
    }
    const backup = filePath.replace(/\.json$/, '') + `.corrupt-${Date.now()}.json`
    try {
      renameSync(filePath, backup)
    } catch {
      // If even the backup fails we still start with defaults; the warning is surfaced in Diagnostics.
    }
    this.value = defaults()
    this.write(this.value)
  }

  get(): z.infer<S> {
    return this.value
  }

  /** Validate and persist. Throws (without writing) if the next value is invalid. */
  set(next: z.infer<S>): z.infer<S> {
    const parsed = this.schema.parse(next) as z.infer<S>
    this.write(parsed)
    this.value = parsed
    return parsed
  }

  update(fn: (current: z.infer<S>) => z.infer<S>): z.infer<S> {
    return this.set(fn(this.value))
  }

  private write(v: unknown): void {
    const tmp = `${this.filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(v, null, 2), { encoding: 'utf8', mode: 0o600 })
    try {
      renameSync(tmp, this.filePath)
    } catch (err) {
      try {
        unlinkSync(tmp)
      } catch {
        /* ignore */
      }
      throw err
    }
  }
}

/** Probe that the data directory accepts writes and reads back the same bytes. */
export function probeStorage(dir: string): { ok: boolean; detail: string } {
  const probe = `${dir}/.write-probe-${process.pid}`
  try {
    mkdirSync(dir, { recursive: true })
    const token = String(Date.now())
    writeFileSync(probe, token, 'utf8')
    const back = readFileSync(probe, 'utf8')
    unlinkSync(probe)
    return back === token ? { ok: true, detail: 'Read/write OK' } : { ok: false, detail: 'Read-back mismatch' }
  } catch (err) {
    return { ok: false, detail: (err as Error).message }
  }
}
