// Contract for the DM Purge module. Connects ONE selfbot account and deletes
// YOUR OWN messages in a given channel (a DM or a server channel), up to a set
// amount, with live progress. Ported from the "DM Purge" selfbot script.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Only ever deletes the user's OWN messages.

export type DpLink = 'offline' | 'connecting' | 'online' | 'error'

export interface DpAccountRef {
  id: string
  label: string
  username: string | null
}

export interface DpConfig {
  /** Channel id to purge in (DM or server channel). */
  channelId: string
  /** How many of your own messages to delete. */
  amount: number
}

export interface DpProgress {
  running: boolean
  scanned: number
  deleted: number
  failed: number
  target: number
}

export interface DpLog {
  level: 'info' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface DpState {
  link: DpLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: DpAccountRef[]
  config: DpConfig
  progress: DpProgress
  logs: DpLog[]
}

export const DP = {
  getState: 'dp:getState',
  setAccount: 'dp:setAccount',
  connect: 'dp:connect',
  disconnect: 'dp:disconnect',
  setConfig: 'dp:setConfig',
  purge: 'dp:purge',
  stop: 'dp:stop',
  clearLog: 'dp:clearLog',
  event: 'dp:event'
} as const

export const DP_DEFAULT_CONFIG: DpConfig = {
  channelId: '',
  amount: 20
}

export const DP_MAX_AMOUNT = 500

export interface DpApi {
  getState(): Promise<DpState>
  setAccount(id: string | null): Promise<DpState>
  connect(): Promise<DpState>
  disconnect(): Promise<DpState>
  setConfig(patch: Partial<DpConfig>): Promise<DpState>
  purge(): Promise<DpState>
  stop(): Promise<DpState>
  clearLog(): Promise<DpState>
  onEvent(cb: (s: DpState) => void): () => void
}
