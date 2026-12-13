// Contract for the Dynamic Values module (port of the "Custom Dynamic Values"
// selfbot script). The user creates `{key}` values that rotate between several
// texts on a timer; any text field of the Rich Presence can then use them
// (e.g. name "Darling {my_status}"). The values are app-wide, not tied to an
// account: this module never talks to Discord itself → needsToken:false.

/** One live value as listed by the engine (built-in or from a module). */
export interface DynValueInfo {
  key: string
  /** 'builtin', 'dynvalues', 'lyrics', ... */
  source: string
  /** Current text. */
  value: string
}

export type DvMode = 'sequence' | 'random'

export interface DvValue {
  /** snake_case, 2 to 32 chars, used as {key}. */
  key: string
  /** The texts it rotates between (at least one). */
  items: string[]
  /** Seconds each text stays before the next one. */
  intervalSec: number
  /** In order, or a random pick every interval (never the same twice in a row). */
  mode: DvMode
}

export interface DvState {
  values: DvValue[]
  /** Every key usable in the Rich Presence right now, with its live text. */
  available: DynValueInfo[]
}

export interface DvSaveResult {
  ok: boolean
  /** i18n key of the problem, when ok is false. */
  error?: string
  state: DvState
}

export const DV = {
  getState: 'dv:getState',
  save: 'dv:save',
  remove: 'dv:remove',
  event: 'dv:event'
} as const

export interface DvApi {
  getState(): Promise<DvState>
  /** Create or update a value. Pass `previousKey` to rename an existing one. */
  save(value: DvValue, previousKey?: string | null): Promise<DvSaveResult>
  remove(key: string): Promise<DvState>
  onEvent(cb: (s: DvState) => void): () => void
}

export const DV_KEY_RE = /^[a-z0-9_]{2,32}$/
export const DV_MAX_VALUES = 50
export const DV_MAX_ITEMS = 200
export const DV_MIN_INTERVAL = 1
export const DV_DEFAULT_INTERVAL = 30

/**
 * Parse a duration typed by the user: "45", "30s", "2m", "1h30m" → seconds.
 * Bare numbers are seconds. Falls back to 30s when nothing usable is typed.
 */
export function dvParseDuration(text: string): number {
  const s = String(text ?? '').trim().toLowerCase()
  if (!s) return DV_DEFAULT_INTERVAL
  if (/^\d+$/.test(s)) return Math.max(DV_MIN_INTERVAL, Number(s))
  let total = 0
  let num = ''
  let sawUnit = false
  for (const ch of s) {
    if (ch >= '0' && ch <= '9') num += ch
    else if (ch === 'h' || ch === 'm' || ch === 's') {
      if (num) total += Number(num) * (ch === 'h' ? 3600 : ch === 'm' ? 60 : 1)
      num = ''
      sawUnit = true
    }
  }
  if (num && !sawUnit) total += Number(num)
  return Math.max(DV_MIN_INTERVAL, total > 0 ? total : DV_DEFAULT_INTERVAL)
}

/** Seconds → "1h30m" / "2m" / "45s", the inverse of dvParseDuration. */
export function dvFormatDuration(sec: number): string {
  const n = Math.max(DV_MIN_INTERVAL, Math.round(Number(sec) || DV_DEFAULT_INTERVAL))
  const h = Math.floor(n / 3600)
  const m = Math.floor((n % 3600) / 60)
  const s = n % 60
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${s || (!h && !m) ? `${s}s` : ''}`
}
