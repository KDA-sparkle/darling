// Contract for the Random Nickname module. Connects ONE selfbot account and
// sets a random, themed, funny nickname in a chosen server (or every server),
// either on demand or on a rotation timer. Ported from the "Random Nickname"
// selfbot script (which exposed a <p>newnick command); here it is a UI module.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type RnLink = 'offline' | 'connecting' | 'online' | 'error'

/** Theme ids for the word pools (the pools themselves live in the driver). */
export const RN_THEMES = [
  'random',
  'tech',
  'food',
  'animal',
  'job',
  'military',
  'location',
  'status',
  'gaming'
] as const
export type RnTheme = (typeof RN_THEMES)[number]

export interface RnGuildRef {
  id: string
  name: string
}

export interface RnAccountRef {
  id: string
  label: string
  username: string | null
}

export interface RnLog {
  nick: string
  guild: string
  ok: boolean
  at: number
}

export interface RnConfig {
  theme: RnTheme
  /** 'all' = every server where a nickname can be set, else a single guild id. */
  target: string
  /** Auto-rotate the nickname every N minutes (0 = manual only). */
  rotateMinutes: number
}

export interface RnState {
  link: RnLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: RnAccountRef[]
  guilds: RnGuildRef[]
  enabled: boolean
  config: RnConfig
  lastNick: string | null
  rolledCount: number
  logs: RnLog[]
}

export const RN = {
  getState: 'rn:getState',
  setAccount: 'rn:setAccount',
  connect: 'rn:connect',
  disconnect: 'rn:disconnect',
  setEnabled: 'rn:setEnabled',
  setConfig: 'rn:setConfig',
  rollNow: 'rn:rollNow',
  clearLog: 'rn:clearLog',
  event: 'rn:event'
} as const

export const RN_DEFAULT_CONFIG: RnConfig = {
  theme: 'random',
  target: 'all',
  rotateMinutes: 0
}

export interface RnApi {
  getState(): Promise<RnState>
  setAccount(id: string | null): Promise<RnState>
  connect(): Promise<RnState>
  disconnect(): Promise<RnState>
  setEnabled(on: boolean): Promise<RnState>
  setConfig(patch: Partial<RnConfig>): Promise<RnState>
  /** Generate a fresh nickname and apply it to the configured target now. */
  rollNow(): Promise<RnState>
  clearLog(): Promise<RnState>
  onEvent(cb: (s: RnState) => void): () => void
}
