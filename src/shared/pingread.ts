// Contract for the Ping Auto Read module. Connects ONE selfbot account and marks
// a channel as read as soon as you get pinged there, so your unread badge stays
// clean. Scope can be every server, a list of servers, or a list of channels.
// Ported from the "Ping Auto Read" selfbot script.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type PaLink = 'offline' | 'connecting' | 'online' | 'error'

export interface PaAccountRef {
  id: string
  label: string
  username: string | null
}

export interface PaLog {
  guild: string
  author: string
  at: number
  /** The ping message that was marked read, for a clickable link. */
  guildId?: string
  channelId?: string
  messageId?: string
}

export interface PaConfig {
  /** Also react to @everyone / @here pings, not just direct mentions of you. */
  includeEveryone: boolean
  /** Mark read in every server (ignores the lists below). */
  all: boolean
  /** Guild ids to watch (when `all` is off). */
  servers: string[]
  /** Channel ids to watch (when `all` is off). */
  channels: string[]
}

export interface PaState {
  link: PaLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: PaAccountRef[]
  enabled: boolean
  config: PaConfig
  readCount: number
  logs: PaLog[]
}

export const PA = {
  getState: 'pa:getState',
  setAccount: 'pa:setAccount',
  connect: 'pa:connect',
  disconnect: 'pa:disconnect',
  setEnabled: 'pa:setEnabled',
  setConfig: 'pa:setConfig',
  clearLog: 'pa:clearLog',
  event: 'pa:event'
} as const

export const PA_DEFAULT_CONFIG: PaConfig = {
  includeEveryone: false,
  all: true,
  servers: [],
  channels: []
}

export interface PaApi {
  getState(): Promise<PaState>
  setAccount(id: string | null): Promise<PaState>
  connect(): Promise<PaState>
  disconnect(): Promise<PaState>
  setEnabled(on: boolean): Promise<PaState>
  setConfig(patch: Partial<PaConfig>): Promise<PaState>
  clearLog(): Promise<PaState>
  onEvent(cb: (s: PaState) => void): () => void
}
