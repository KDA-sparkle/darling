// Contract for the Welcome & anti-raid module. Connects ONE selfbot account,
// watches a guild for new members, greets them (channel message or DM) and,
// when a join flood is detected, enters "raid mode" and can kick or ban the
// incoming members.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (against Discord
// ToS, ban risk) → needsToken:true. Treated as the user's OWN account, acting
// in a server the user moderates (kick/ban need the account's permissions).

export type WgLink = 'offline' | 'connecting' | 'online' | 'error'
export type WgAction = 'alert' | 'kick' | 'ban'

export interface WgLog {
  level: string
  text: string
  at: number
}

export interface WgAccountRef {
  id: string
  label: string
  username: string | null
}

export interface WgConfig {
  /** Guild to watch (empty = watch none). */
  guildId: string
  // --- welcome ---
  welcomeEnabled: boolean
  /** Send the greeting as a direct message instead of in a channel. */
  welcomeDm: boolean
  welcomeChannelId: string
  /** Placeholders: {user} mention, {username}, {server}, {count}. */
  welcomeMessage: string
  // --- anti-raid ---
  raidEnabled: boolean
  /** Number of joins within the window that triggers raid mode. */
  raidThreshold: number
  raidWindowSec: number
  /** What to do to members that join during a raid (or too-young accounts). */
  raidAction: WgAction
  /** Flag accounts younger than this many days (0 = off). */
  minAccountAgeDays: number
  /** Where raid alerts are posted (empty = log only). */
  alertChannelId: string
}

export interface WgState {
  link: WgLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: WgAccountRef[]
  config: WgConfig
  /** Name of the watched guild once resolved. */
  guildName: string | null
  /** True while a join flood is active. */
  raidActive: boolean
  /** Joins seen inside the current window. */
  recentJoins: number
  /** Total greetings sent this session. */
  greeted: number
  /** Total members acted on (kicked/banned) this session. */
  actioned: number
  logs: WgLog[]
}

export const WG = {
  getState: 'wg:getState',
  setAccount: 'wg:setAccount',
  connect: 'wg:connect',
  disconnect: 'wg:disconnect',
  setConfig: 'wg:setConfig',
  testWelcome: 'wg:testWelcome',
  resetRaid: 'wg:resetRaid',
  clearLogs: 'wg:clearLogs',
  event: 'wg:event'
} as const

export const WG_DEFAULT_CONFIG: WgConfig = {
  guildId: '',
  welcomeEnabled: true,
  welcomeDm: false,
  welcomeChannelId: '',
  welcomeMessage: 'Bienvenue {user} sur {server} ! Tu es notre {count}e membre.',
  raidEnabled: false,
  raidThreshold: 10,
  raidWindowSec: 10,
  raidAction: 'alert',
  minAccountAgeDays: 0,
  alertChannelId: ''
}

export const WG_EXAMPLE_MESSAGE_EN = 'Welcome {user} to {server}! You are member #{count}.'

export interface WgApi {
  getState(): Promise<WgState>
  /** Pick which vault account to drive (null = none). */
  setAccount(id: string | null): Promise<WgState>
  /** Log the selfbot in (required before watching a guild). */
  connect(): Promise<WgState>
  /** Log the selfbot out. */
  disconnect(): Promise<WgState>
  /** Merge a config patch; persisted and applied live. */
  setConfig(patch: Partial<WgConfig>): Promise<WgState>
  /** Send the welcome message to yourself, to preview channel + template. */
  testWelcome(): Promise<WgState>
  /** Clear raid mode manually. */
  resetRaid(): Promise<WgState>
  clearLogs(): Promise<WgState>
  onEvent(cb: (s: WgState) => void): () => void
}
