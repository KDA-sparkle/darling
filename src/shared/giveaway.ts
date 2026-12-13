// Contract for the Giveaway Joiner module. Connects ONE selfbot account and,
// while active, watches for likely giveaway messages and enters them by
// clicking the giveaway button (or reacting, as a fallback) after a randomized
// delay. Scoped by keywords, a blacklist, optional channel/server filters and a
// bot-only filter.
//
// Ported (scoped) from the "Giveaway Joiner" selfbot script.
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Entering giveaways with a user account can also get you
// disqualified or banned by the giveaway host.

export type GwLink = 'offline' | 'connecting' | 'online' | 'error'

export interface GwAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GwConfig {
  /** Words that mark a message as a giveaway (any match). */
  keywords: string[]
  /** Words that, if present, make the module skip the message. */
  blacklist: string[]
  /** Only consider messages authored by bots. */
  botsOnly: boolean
  /** Require a clickable button; otherwise a button is still preferred. */
  requireButton: boolean
  /** If there is no button, react with the giveaway emoji instead. */
  reactFallback: boolean
  /** Only inside these server ids (empty = all). */
  guildIds: string[]
  /** Only inside these channel ids (empty = all). */
  channelIds: string[]
  /** Random wait before entering, seconds. */
  minDelay: number
  maxDelay: number
}

export interface GwEntry {
  at: number
  channelId: string
  guildName: string | null
  prize: string
  method: 'button' | 'reaction'
  /** Ids of the giveaway message, for a clickable link (absent on old entries). */
  guildId?: string | null
  messageId?: string
}

export interface GwLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
  /** Set when the line is about a specific giveaway message (clickable link). */
  guildId?: string | null
  channelId?: string
  messageId?: string
}

export interface GwState {
  link: GwLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: GwAccountRef[]
  enabled: boolean
  config: GwConfig
  joined: number
  skipped: number
  entries: GwEntry[]
  logs: GwLog[]
}

export const GW = {
  getState: 'gw:getState',
  setAccount: 'gw:setAccount',
  connect: 'gw:connect',
  disconnect: 'gw:disconnect',
  setEnabled: 'gw:setEnabled',
  setConfig: 'gw:setConfig',
  reset: 'gw:reset',
  clearLog: 'gw:clearLog',
  event: 'gw:event'
} as const

export const GW_DELAY_FLOOR = 2
export const GW_DELAY_CEIL = 600

export const GW_DEFAULT_KEYWORDS = [
  'giveaway',
  'sorteo',
  'raffle',
  'concours',
  'cadeau',
  'gewinnspiel',
  'sorteio',
  'drop',
  'claim',
  'winners',
  '🎉',
  '🎁'
]

export const GW_DEFAULT_BLACKLIST = ['ban', 'kick', 'mute', 'timeout', 'scam']

export const GW_DEFAULT_CONFIG: GwConfig = {
  keywords: [...GW_DEFAULT_KEYWORDS],
  blacklist: [...GW_DEFAULT_BLACKLIST],
  botsOnly: true,
  requireButton: true,
  reactFallback: false,
  guildIds: [],
  channelIds: [],
  minDelay: 5,
  maxDelay: 45
}

export interface GwApi {
  getState(): Promise<GwState>
  setAccount(id: string | null): Promise<GwState>
  connect(): Promise<GwState>
  disconnect(): Promise<GwState>
  setEnabled(on: boolean): Promise<GwState>
  setConfig(patch: Partial<GwConfig>): Promise<GwState>
  reset(): Promise<GwState>
  clearLog(): Promise<GwState>
  onEvent(cb: (s: GwState) => void): () => void
}
