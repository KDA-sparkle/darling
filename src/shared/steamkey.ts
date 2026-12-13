// Contract for the Steam Key Redeemer module. Connects ONE selfbot account to
// watch chosen channels/servers for Steam-key-shaped text, and redeems each new
// key through Steam's store endpoint using YOUR Steam cookies. The Steam cookies
// (sessionid + steamLoginSecure) are stored OS-encrypted (safeStorage), never in
// clear text, and are never sent back to the renderer. Ported from the "Steam
// Key Redeemer" selfbot script, with built-in rate-limit protection.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Steam cookies are the user's OWN account.

export type SkrLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SkrAccountRef {
  id: string
  label: string
  username: string | null
}

export type SkrMode = 'allowlist' | 'all'

export interface SkrConfig {
  /** 'allowlist' = only the listed servers/channels; 'all' = everywhere. */
  mode: SkrMode
  guildIds: string[]
  channelIds: string[]
  watchDms: boolean
  /** Seconds between redeem attempts. */
  delaySeconds: number
  /** Pause before Steam's ~50/hour lockout. */
  maxFailuresPerHour: number
  /** Minutes to wait when paused. */
  cooldownMinutes: number
  /** Stop a message's remaining keys after this many invalid ones. */
  maxFailsPerMessage: number
}

export interface SkrStats {
  ok: number
  failed: number
  owned: number
  queued: number
}

export interface SkrLog {
  level: 'info' | 'warn' | 'error' | 'success' | 'owned'
  text: string
  at: number
}

export interface SkrState {
  link: SkrLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: SkrAccountRef[]
  enabled: boolean
  config: SkrConfig
  /** Whether Steam cookies are set (never the cookies themselves). */
  cookiesSet: boolean
  stats: SkrStats
  /** Unix ms until which redeeming is paused (0 = not paused). */
  pausedUntil: number
  logs: SkrLog[]
}

export const SKR = {
  getState: 'skr:getState',
  setAccount: 'skr:setAccount',
  connect: 'skr:connect',
  disconnect: 'skr:disconnect',
  setEnabled: 'skr:setEnabled',
  setConfig: 'skr:setConfig',
  setCookies: 'skr:setCookies',
  clearCookies: 'skr:clearCookies',
  clearSeen: 'skr:clearSeen',
  clearLog: 'skr:clearLog',
  event: 'skr:event'
} as const

export const SKR_DEFAULT_CONFIG: SkrConfig = {
  mode: 'allowlist',
  guildIds: [],
  channelIds: [],
  watchDms: false,
  delaySeconds: 4,
  maxFailuresPerHour: 35,
  cooldownMinutes: 60,
  maxFailsPerMessage: 3
}

export interface SkrApi {
  getState(): Promise<SkrState>
  setAccount(id: string | null): Promise<SkrState>
  connect(): Promise<SkrState>
  disconnect(): Promise<SkrState>
  setEnabled(on: boolean): Promise<SkrState>
  setConfig(patch: Partial<SkrConfig>): Promise<SkrState>
  /** Store Steam cookies (OS-encrypted). Pass empty strings to do nothing. */
  setCookies(sessionid: string, steamLoginSecure: string): Promise<SkrState>
  clearCookies(): Promise<SkrState>
  clearSeen(): Promise<SkrState>
  clearLog(): Promise<SkrState>
  onEvent(cb: (s: SkrState) => void): () => void
}
