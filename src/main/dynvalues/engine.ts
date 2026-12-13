import { EventEmitter } from 'node:events'
import type { DynValueInfo } from '@shared/dynvalues'

/**
 * Dynamic values engine, shared by every feature that shows text on Discord
 * (first user: the Rich Presence). A dynamic value is a `{key}` placeholder
 * whose text is computed live each time it is read:
 *
 *   - built-in values: {time}, {date}, {day}, {uptime}
 *   - values registered by modules: the rotating values of "Custom Dynamic
 *     Values", the current line of "Lyrics Manager" ({custom_lyrics}), ...
 *
 * `resolve(text)` replaces every known `{key}`; unknown keys are left as typed
 * so a typo stays visible instead of silently disappearing.
 * Emits 'change' when the set of registered keys changes.
 */

type Provider = () => string | null | undefined

interface Entry {
  source: string
  fn: Provider
}

/** Keys are snake_case, 2 to 32 chars (same rule as the original scripts). */
export const DYN_KEY_RE = /^[a-z0-9_]{2,32}$/
const TOKEN_RE = /\{([a-z0-9_]{2,32})\}/g
/** Discord caps activity strings at 128 chars; one value never takes more. */
const MAX_VALUE_LEN = 128

const startedAt = Date.now()
const two = (n: number): string => String(n).padStart(2, '0')

function uptime(): string {
  const mins = Math.floor((Date.now() - startedAt) / 60000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h ${two(m)}m` : `${m}m`
}

const BUILTINS: Record<string, Provider> = {
  time: () => {
    const d = new Date()
    return `${two(d.getHours())}:${two(d.getMinutes())}`
  },
  date: () => new Date().toLocaleDateString(),
  day: () => new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date()),
  uptime
}

class DynValuesEngine extends EventEmitter {
  private providers = new Map<string, Entry>()

  /** Built-in keys can't be taken over by a module. */
  isBuiltin(key: string): boolean {
    return key in BUILTINS
  }

  /** Register (or replace) a provider. Returns false for an invalid/reserved key. */
  register(key: string, source: string, fn: Provider): boolean {
    if (!DYN_KEY_RE.test(key) || this.isBuiltin(key)) return false
    const owner = this.providers.get(key)
    if (owner && owner.source !== source) return false
    this.providers.set(key, { source, fn })
    this.emit('change')
    return true
  }

  /** Drop a key, only if it belongs to `source`. */
  unregister(key: string, source: string): void {
    const e = this.providers.get(key)
    if (e && e.source === source) {
      this.providers.delete(key)
      this.emit('change')
    }
  }

  /** True when `key` is taken by another source (or is a built-in). */
  isTakenByOther(key: string, source: string): boolean {
    if (this.isBuiltin(key)) return true
    const e = this.providers.get(key)
    return !!e && e.source !== source
  }

  /** Current text of one key, or null if unknown. */
  get(key: string): string | null {
    const fn = BUILTINS[key] || this.providers.get(key)?.fn
    if (!fn) return null
    try {
      const v = fn()
      return v == null ? '' : String(v).slice(0, MAX_VALUE_LEN)
    } catch {
      return ''
    }
  }

  hasTokens(text: string | null | undefined): boolean {
    if (!text) return false
    TOKEN_RE.lastIndex = 0
    return TOKEN_RE.test(text)
  }

  /** Replace every known {key} in `text` by its live value. */
  resolve(text: string | null | undefined): string {
    if (!text) return ''
    return text.replace(TOKEN_RE, (whole, key: string) => {
      const v = this.get(key)
      return v === null ? whole : v
    })
  }

  /** Every available key with its source and current value (for the UI). */
  list(): DynValueInfo[] {
    const out: DynValueInfo[] = Object.keys(BUILTINS).map((key) => ({ key, source: 'builtin', value: this.get(key) ?? '' }))
    for (const [key, e] of [...this.providers.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      out.push({ key, source: e.source, value: this.get(key) ?? '' })
    }
    return out
  }
}

/** The single, app-wide engine. */
export const dynValues = new DynValuesEngine()
