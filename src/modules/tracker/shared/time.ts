/**
 * Timezone-aware date helpers. All timestamps are stored as ISO-8601 instants;
 * calendar questions ("is this today?") are answered in an explicit IANA zone.
 */

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const partsCache = new Map<string, Intl.DateTimeFormat>()

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  let fmt = partsCache.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    partsCache.set(timeZone, fmt)
  }
  const out: Record<string, number> = {}
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  return {
    year: out.year!,
    month: out.month!,
    day: out.day!,
    hour: out.hour! % 24,
    minute: out.minute!,
    second: out.second!
  }
}

/** Calendar day of an instant in a zone, as YYYY-MM-DD. */
export function localDateKey(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function isSameLocalDay(a: Date, b: Date, timeZone: string): boolean {
  return localDateKey(a, timeZone) === localDateKey(b, timeZone)
}

/** Offset (ms) of a zone from UTC at a given instant. */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/**
 * Convert a wall-clock time ("2026-03-29T02:30") in a zone to a UTC instant.
 * Non-existent times (DST gap) resolve forward; ambiguous times (DST overlap) resolve to the later, standard-time instant.
 */
export function zonedWallTimeToUtc(wall: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(wall)
  if (!m) throw new Error(`Invalid wall time: ${wall}`)
  const [, y, mo, d, h, mi, s] = m
  const guess = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +(s ?? 0))
  // Two passes handle offsets that differ either side of a transition.
  let ts = guess - zoneOffsetMs(new Date(guess), timeZone)
  ts = guess - zoneOffsetMs(new Date(ts), timeZone)
  return new Date(ts)
}

/** Value for an <input type="datetime-local"> in a zone. */
export function toWallTime(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

export function minutesOfDay(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone)
  return p.hour * 60 + p.minute
}

function hhmmToMinutes(v: string): number {
  const [h, m] = v.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Quiet hours may wrap past midnight (e.g. 23:00 → 08:00). Equal start/end means disabled. */
export function isInQuietHours(now: Date, start: string, end: string, timeZone: string): boolean {
  const s = hhmmToMinutes(start)
  const e = hhmmToMinutes(end)
  if (s === e) return false
  const cur = minutesOfDay(now, timeZone)
  return s < e ? cur >= s && cur < e : cur >= s || cur < e
}

export interface DurationParts {
  days: number
  hours: number
  minutes: number
}

export function splitDuration(ms: number): DurationParts {
  const total = Math.max(0, Math.floor(ms / MINUTE))
  return { days: Math.floor(total / 1440), hours: Math.floor((total % 1440) / 60), minutes: total % 60 }
}

/** Compact countdown like "2d 4h", "3h 15m", "12m", "<1m". Language-neutral units. */
export function formatCountdown(ms: number): string {
  if (ms < MINUTE) return '<1m'
  const { days, hours, minutes } = splitDuration(ms)
  if (days > 0) return hours ? `${days}d ${hours}h` : `${days}d`
  if (hours > 0) return minutes ? `${hours}h ${minutes}m` : `${hours}h`
  return `${minutes}m`
}

export function formatMinutes(min: number): string {
  return formatCountdown(min * MINUTE)
}

export function formatDateTime(iso: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  }).format(new Date(iso))
}
