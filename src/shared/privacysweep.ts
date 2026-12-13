// Contract for the Privacy Sweep module. Connects ONE selfbot account, scans
// YOUR OWN recent messages for sensitive-looking info (emails, phone numbers,
// addresses, tokens, API keys, payment wording...), previews the matches, and
// lets you delete them. Ported from the "Privacy Sweep" selfbot script.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Only ever reads/deletes the user's OWN messages.

export type PsLink = 'offline' | 'connecting' | 'online' | 'error'

export interface PsAccountRef {
  id: string
  label: string
  username: string | null
}

export type PsScope = 'dms' | 'servers' | 'all' | 'channel'

export interface PsFinding {
  channelId: string
  channelName: string
  messageId: string
  /** Pattern labels that matched (e.g. "email address"). */
  kinds: string[]
  /** Short, redacted preview of the message. */
  snippet: string
  at: number
}

export interface PsConfig {
  scope: PsScope
  /** Channel id when scope is 'channel'. */
  channelId: string
  /** Messages to scan per channel. */
  limit: number
}

export interface PsStats {
  scanned: number
  flagged: number
  deleted: number
  failed: number
}

export interface PsLog {
  level: 'info' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface PsState {
  link: PsLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: PsAccountRef[]
  config: PsConfig
  scanning: boolean
  findings: PsFinding[]
  stats: PsStats
  logs: PsLog[]
}

export const PS = {
  getState: 'ps:getState',
  setAccount: 'ps:setAccount',
  connect: 'ps:connect',
  disconnect: 'ps:disconnect',
  setConfig: 'ps:setConfig',
  scan: 'ps:scan',
  stop: 'ps:stop',
  deleteOne: 'ps:deleteOne',
  deleteAll: 'ps:deleteAll',
  clearFindings: 'ps:clearFindings',
  clearLog: 'ps:clearLog',
  event: 'ps:event'
} as const

export const PS_DEFAULT_CONFIG: PsConfig = {
  scope: 'dms',
  channelId: '',
  limit: 300
}

export const PS_MAX_LIMIT = 3000

export interface PsApi {
  getState(): Promise<PsState>
  setAccount(id: string | null): Promise<PsState>
  connect(): Promise<PsState>
  disconnect(): Promise<PsState>
  setConfig(patch: Partial<PsConfig>): Promise<PsState>
  scan(): Promise<PsState>
  stop(): Promise<PsState>
  deleteOne(channelId: string, messageId: string): Promise<PsState>
  deleteAll(): Promise<PsState>
  clearFindings(): Promise<PsState>
  clearLog(): Promise<PsState>
  onEvent(cb: (s: PsState) => void): () => void
}
