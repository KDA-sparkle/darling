// Discord activity-badge spoofer — ported from the `spoof-discord-badges`
// project. Drives the three "orb" activity badges (play time, game variety,
// stream time) by posting client-shaped events to /api/v9/science, and mirrors
// the live account profile. Selfbot (user token) — against the Discord ToS.

export type BgOrbKey = 'game_time' | 'variety' | 'streaming'

export interface BgOrb {
  key: BgOrbKey
  label: string
  unit: string
  /** Current progress value as Discord reports it, if known. */
  value: number | null
  tier: number | null
  tierName: string | null
  /** Next threshold the orb is climbing toward, if any. */
  nextThreshold: number | null
  nextName: string | null
  thresholds: number[]
}

export interface BgFlag {
  label: string
  glyph: string
}

export interface BgProfile {
  id: string | null
  username: string | null
  globalName: string | null
  avatar: string | null
  banner: string | null
  accentColor: number | null
  bio: string | null
  pronouns: string | null
  createdAt: string | null
  nitro: string | null
  flags: BgFlag[]
  orbs: BgOrb[]
}

export type BgLogLevel = 'info' | 'ok' | 'warn' | 'error' | 'sent'

export interface BgLog {
  ts: number
  level: BgLogLevel
  target?: string
  msg: string
}

export type BgRunning = null | 'game_hours' | 'games_played' | 'stream'

export interface BgState {
  hasToken: boolean
  user: string | null
  hasCookie: boolean
  hasFingerprint: boolean
  gamesLoaded: number
  authReady: boolean
  running: BgRunning
  streamLive: boolean
  totals: { games: number; hours: number; streamHours: number }
  profile: BgProfile | null
  logs: BgLog[]
}

export interface BgResult {
  ok: boolean
  error?: string
  user?: string
}

export const BG = {
  getState: 'bg:getState',
  useToken: 'bg:useToken',
  forget: 'bg:forget',
  setCookie: 'bg:setCookie',
  pickExe: 'bg:pickExe',
  setFingerprint: 'bg:setFingerprint',
  refreshProfile: 'bg:refreshProfile',
  gameHours: 'bg:gameHours',
  gamesPlayed: 'bg:gamesPlayed',
  stream: 'bg:stream',
  stopStream: 'bg:stopStream',
  importState: 'bg:importState',
  clear: 'bg:clear',
  event: 'bg:event'
} as const

/** Shape of the origin project's science_state.json (partial, what we import). */
export interface BgImport {
  cookie?: string
  fingerprint?: string
  used_games?: string[]
  total_games_claimed?: number
  total_hours_claimed?: number
  total_stream_hours_claimed?: number
}

export interface BadgesApi {
  getState(): Promise<BgState>
  useToken(opts: { vaultId?: string; token?: string }): Promise<BgResult>
  forget(): Promise<BgState>
  setCookie(cookie: string): Promise<BgState>
  /** Open a file dialog and return the chosen .exe path (or ''). */
  pickExe(): Promise<string>
  setFingerprint(opts: { path?: string; pid?: number }): Promise<BgResult>
  refreshProfile(): Promise<BgState>
  gameHours(opts: { count: number; hours: number }): Promise<BgResult>
  gamesPlayed(opts: { count: number }): Promise<BgResult>
  stream(opts: { hours: number; live: boolean; guildId?: string; channelId?: string }): Promise<BgResult>
  stopStream(): Promise<void>
  /** Merge an origin science_state.json (cookie, fingerprint, counters, used games). */
  importState(data: BgImport): Promise<{ ok: boolean; error?: string; state?: BgState }>
  clear(): Promise<BgState>
  onEvent(cb: (state: BgState) => void): () => void
}
