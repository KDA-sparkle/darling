// Contract for the Stats module, counts activity per account (selfbot) over
// time: messages sent / seen, reactions added / received, pings received, and
// servers joined. It drives Discord *user* tokens through discord.js-selfbot-v13
// (against Discord's ToS, ban risk) → needsToken:true. Treated as the user's OWN
// accounts. Only COUNTS are stored, never message content.

// NOTE: 'voice' is a DURATION in milliseconds, not a count like the others. It
// rides in the same per-bucket store (just a number that accumulates), but the
// UI formats it as a time and keeps it out of the "all" total, the per-server
// ranking and the count chart. See formatVoiceMs and VOICE_KIND.
export type StatKind = 'sent' | 'seen' | 'reacted' | 'reactionIn' | 'ping' | 'serverJoin' | 'voice'

export const STAT_KINDS: StatKind[] = ['sent', 'seen', 'reacted', 'reactionIn', 'ping', 'serverJoin', 'voice']

/** The one duration kind (ms), handled apart from the counts in the UI. */
export const VOICE_KIND: StatKind = 'voice'

/** Count kinds only (every kind except the voice duration). */
export const COUNT_KINDS: StatKind[] = STAT_KINDS.filter((k) => k !== VOICE_KIND)

/** Format a voice duration (ms) as a short human string: 38s, 47m, 2h14. */
export function formatVoiceMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rem = m % 60
  return rem ? `${h}h${String(rem).padStart(2, '0')}` : `${h}h`
}

export type StatPeriod = '24h' | '7d' | '30d'

export type StatLink = 'online' | 'connecting' | 'offline' | 'error'

export type StatTotals = Record<StatKind, number>

export interface StatPoint {
  /** Bucket start, epoch ms. */
  t: number
  counts: StatTotals
}

export interface StatAccount {
  id: string
  label: string
  username: string | null
  link: StatLink
  error: string | null
  /** Whether this account is currently being tracked (gateway connected). */
  tracking: boolean
}

export interface StatServer {
  guildId: string
  name: string
  totals: StatTotals
}

export interface StatsSummary {
  totals: StatTotals
  /** Bucketed series across the requested period, oldest → newest. */
  series: StatPoint[]
  /** Per-server breakdown within the period, ranked by total activity. */
  byServer: StatServer[]
}

/** Pseudo-guild id used to bucket DMs / group DMs (no real guild). */
export const DM_GUILD = 'dm'

export function emptyTotals(): StatTotals {
  return { sent: 0, seen: 0, reacted: 0, reactionIn: 0, ping: 0, serverJoin: 0, voice: 0 }
}

export const STATS = {
  list: 'stats:list',
  start: 'stats:start',
  stop: 'stats:stop',
  summary: 'stats:summary',
  reset: 'stats:reset',
  accounts: 'stats:accounts', // push: StatAccount[]
  tick: 'stats:tick' // push: accountId whose counts changed
} as const

export interface StatsApi {
  list(): Promise<StatAccount[]>
  start(id: string): Promise<StatAccount[]>
  stop(id: string): Promise<StatAccount[]>
  summary(id: string, period: StatPeriod): Promise<StatsSummary>
  reset(id: string): Promise<void>
  onAccounts(cb: (accounts: StatAccount[]) => void): () => void
  onTick(cb: (id: string) => void): () => void
}
