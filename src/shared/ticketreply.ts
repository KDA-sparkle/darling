// Contract for the Ticket Replier module (selfbot version). Connects ONE selfbot
// account and, when a new ticket channel is created in a watched server, waits a
// moment then posts a canned reply. Ported from the "Ticket Replier" selfbot
// script. (The real-bot ticket system lives in the Bots hub; this is the
// account-driven one.)
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type TrLink = 'offline' | 'connecting' | 'online' | 'error'

export interface TrAccountRef {
  id: string
  label: string
  username: string | null
}

export interface TrLog {
  guild: string
  channel: string
  at: number
}

export interface TrConfig {
  /** The message to post in the new ticket channel. */
  message: string
  /** Guild ids to watch. */
  servers: string[]
  /** Only reply when the new channel's name contains this (case-insensitive). */
  nameContains: string
  /** Optional category id the channel must sit under ('' = any). */
  parentId: string
  /** Seconds to "type" before sending. */
  typingSeconds: number
}

export interface TrState {
  link: TrLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: TrAccountRef[]
  enabled: boolean
  config: TrConfig
  guilds: { id: string; name: string }[]
  repliedCount: number
  logs: TrLog[]
}

export const TR = {
  getState: 'tr:getState',
  setAccount: 'tr:setAccount',
  connect: 'tr:connect',
  disconnect: 'tr:disconnect',
  setEnabled: 'tr:setEnabled',
  setConfig: 'tr:setConfig',
  clearLog: 'tr:clearLog',
  event: 'tr:event'
} as const

export const TR_DEFAULT_CONFIG: TrConfig = {
  message: 'Hello, how can I help you?',
  servers: [],
  nameContains: 'ticket',
  parentId: '',
  typingSeconds: 5
}

export interface TrApi {
  getState(): Promise<TrState>
  setAccount(id: string | null): Promise<TrState>
  connect(): Promise<TrState>
  disconnect(): Promise<TrState>
  setEnabled(on: boolean): Promise<TrState>
  setConfig(patch: Partial<TrConfig>): Promise<TrState>
  clearLog(): Promise<TrState>
  onEvent(cb: (s: TrState) => void): () => void
}
