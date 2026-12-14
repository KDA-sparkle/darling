// Discord activity-badge spoofer, ported from the `spoof-discord-badges`
// project. Drives the three "orb" activity badges (play time, game variety,
// stream time) by posting client-shaped events to /api/v9/science, and mirrors
// the live account profile. Selfbot (user token), against the Discord ToS.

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

export interface BgBadge {
  icon: string
  label: string
}

export interface BgNameplate {
  /** Animated art of the nameplate collectible (webm). */
  url: string
  /** Static frame fallback (png). */
  still: string
  /** Accessibility description, tooltip only, never shown as text. */
  label: string | null
  palette: string | null
}

/** Discord "Display Name Style" collectible, tints/animates the display name. */
export interface BgNameStyle {
  /** Font family id (see Discord's font table; 10 = SINISTRE, 11 = default…). */
  fontId: number
  /** Effect id (1 SOLID, 2 GRADIENT, 3 NEON, 4 TOON, 5 POP, 6 GLOW, 7 PRISM…). */
  effectId: number
  /** Packed RGB ints, 1-5 depending on the effect. */
  colors: number[]
}

/** One layer image of a profile-frame collectible. */
export interface BgFrameLayer {
  src: string
  /** 'back' renders behind the card, 'front' over it. */
  z: 'front' | 'back'
  /** Which edge the layer hangs from. */
  anchor: 'top' | 'bottom'
}

/**
 * Profile frame (type-3 collectible) that wraps the whole profile card. The
 * overflow/innerWidth metrics are in the frame's design units (innerWidth px
 * wide) and scale to the rendered card width.
 */
export interface BgFrame {
  layers: BgFrameLayer[]
  innerWidth: number
  overflowTop: number
  overflowBottom: number
  overflowHorizontal: number
}

/** Guild "tag" identity (the little COZY-style badge next to the name). */
export interface BgGuildTag {
  tag: string
  badge: string | null
}

export interface BgProfile {
  id: string | null
  username: string | null
  globalName: string | null
  avatar: string | null
  decoration: string | null
  banner: string | null
  accentColor: number | null
  themeColors: [number, number] | null
  /** Animated profile effect overlay (APNG), if the account has one. */
  effect: string | null
  /** Static fallback frame for the effect (reduced-motion / thumbnail). */
  effectStatic: string | null
  /** Collectible nameplate shown behind the name, if any. */
  nameplate: BgNameplate | null
  /** Display-name-style collectible (font + effect + colours), if any. */
  nameStyle: BgNameStyle | null
  /** Profile-frame collectible wrapping the card, if any. */
  frame: BgFrame | null
  /** Guild tag identity (COZY-style badge), if enabled. */
  guildTag: BgGuildTag | null
  bio: string | null
  pronouns: string | null
  createdAt: string | null
  nitro: string | null
  badges: BgBadge[]
  flags: BgFlag[]
  orbs: BgOrb[]
}

export type BgStatus = 'online' | 'idle' | 'dnd' | 'offline'

/** Live presence, only obtainable over the gateway (not REST). */
export interface BgPresence {
  status: BgStatus
  customStatus: string | null
  customEmoji: { id: string | null; name: string | null; animated: boolean } | null
  activity: string | null
  /** gateway link state, so the UI can show "connecting"/"offline" honestly */
  link: 'connecting' | 'live' | 'offline'
}

export type BgLogLevel = 'info' | 'ok' | 'warn' | 'error' | 'sent'

export interface BgLog {
  ts: number
  level: BgLogLevel
  target?: string
  msg: string
}

export type BgRunning = null | 'game_hours' | 'games_played' | 'stream' | 'live_idle'

/** A game currently broadcast by the Live Idle engine. */
export interface BgIdleGame {
  id: string
  name: string
}

/** Live, real-time Game Time idling: broadcasts a Playing presence over the
 *  gateway and sends genuine 5-minute heartbeats. Accrues at 1x real time, the
 *  method Discord still credits (unlike backdated /science bursts). */
export interface BgLiveIdle {
  active: boolean
  games: BgIdleGame[]
  startedAt: number | null
  /** Hours accrued during the current idle session. */
  accruedHours: number
  /** Heartbeats sent so far this session. */
  beats: number
}

/** One connected account, as summarised for the account switcher. Several
 *  accounts can be connected and farming at once; the page shows one at a
 *  time (`currentId`) while the others keep running in the background. */
export interface BgAccount {
  id: string
  user: string | null
  running: BgRunning
  streamLive: boolean
  idleActive: boolean
}

export interface BgState {
  hasToken: boolean
  user: string | null
  hasCookie: boolean
  hasFingerprint: boolean
  gamesLoaded: number
  authReady: boolean
  running: BgRunning
  streamLive: boolean
  liveIdle: BgLiveIdle
  totals: { games: number; hours: number; streamHours: number }
  profile: BgProfile | null
  presence: BgPresence | null
  logs: BgLog[]
  /** Every connected account, so the UI can switch between them. */
  accounts: BgAccount[]
  /** The account these fields describe (the one the page is showing). */
  currentId: string | null
}

export interface BgResult {
  ok: boolean
  error?: string
  user?: string
}

export const BG = {
  getState: 'bg:getState',
  useToken: 'bg:useToken',
  setAccount: 'bg:setAccount',
  forget: 'bg:forget',
  setCookie: 'bg:setCookie',
  pickExe: 'bg:pickExe',
  setFingerprint: 'bg:setFingerprint',
  refreshProfile: 'bg:refreshProfile',
  gameHours: 'bg:gameHours',
  gamesPlayed: 'bg:gamesPlayed',
  stream: 'bg:stream',
  stopStream: 'bg:stopStream',
  liveIdleStart: 'bg:liveIdleStart',
  liveIdleStop: 'bg:liveIdleStop',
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
  /** Connect an account. Keeps any other connected accounts running and makes
   *  this the shown one. */
  useToken(opts: { vaultId?: string; token?: string }): Promise<BgResult>
  /** Switch which connected account the page shows (does not disconnect any). */
  setAccount(id: string): Promise<BgState>
  /** Disconnect the shown account only. */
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
  /** Start real-time Game Time idling. `count` auto-picks that many games, or
   *  pass explicit `gameIds` to pin specific ones (max 5). */
  liveIdleStart(opts: { count?: number; gameIds?: string[] }): Promise<BgResult>
  liveIdleStop(): Promise<BgState>
  /** Merge an origin science_state.json (cookie, fingerprint, counters, used games). */
  importState(data: BgImport): Promise<{ ok: boolean; error?: string; state?: BgState }>
  clear(): Promise<BgState>
  onEvent(cb: (state: BgState) => void): () => void
}
