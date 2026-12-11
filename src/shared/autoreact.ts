// Contract for the Auto React module. Connects ONE selfbot account and reacts
// automatically, in one of two modes:
//   - mirror: when someone reacts with your chosen emoji in the allowed guild/
//     channels, you add the same reaction.
//   - target: react to every message from a chosen user in a chosen guild
//     (optional channel allowlist), with up to 5 emojis.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type ArLink = 'offline' | 'connecting' | 'online' | 'error'
export type ArMode = 'mirror' | 'target'

export interface ArLog {
  text: string
  at: number
  level: string
}

export interface ArAccountRef {
  id: string
  label: string
  username: string | null
}

export interface ArConfig {
  enabled: boolean
  mode: ArMode
  /** Emojis to react with. Unicode or <:name:id>. Max 5. */
  emojis: string[]
  /** Guild the rules apply to. */
  guildId: string
  /** Optional channel allowlist (empty = all channels in the guild). */
  channelIds: string[]
  /** target mode: the user whose messages get reacted to. */
  targetUserId: string
  /** Delay before reacting, in seconds. */
  delaySeconds: number
  /** Ignore messages/reactions from bots. */
  ignoreBots: boolean
}

export interface ArState {
  link: ArLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: ArAccountRef[]
  config: ArConfig
  /** Count of reactions added this session. */
  reactions: number
  logs: ArLog[]
}

export const AR = {
  getState: 'ar:getState',
  setAccount: 'ar:setAccount',
  setConfig: 'ar:setConfig',
  connect: 'ar:connect',
  disconnect: 'ar:disconnect',
  clearLog: 'ar:clearLog',
  event: 'ar:event'
} as const

export interface ArApi {
  getState(): Promise<ArState>
  setAccount(id: string | null): Promise<ArState>
  setConfig(patch: Partial<ArConfig>): Promise<ArState>
  connect(): Promise<ArState>
  disconnect(): Promise<ArState>
  clearLog(): Promise<ArState>
  onEvent(cb: (s: ArState) => void): () => void
}
