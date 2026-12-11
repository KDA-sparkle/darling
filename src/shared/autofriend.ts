// Contract for the Auto-accept friends module. Connects ONE selfbot account
// and, while enabled, auto-accepts incoming friend requests and sends an
// optional welcome DM.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type AfLink = 'offline' | 'connecting' | 'online' | 'error'

export interface AfLog {
  text: string
  at: number
  level: string
}

export interface AfAccountRef {
  id: string
  label: string
  username: string | null
}

export interface AfState {
  link: AfLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: AfAccountRef[]
  enabled: boolean
  /** DM sent after accepting (empty = accept without replying). */
  message: string
  accepted: number
  logs: AfLog[]
}

export const AF = {
  getState: 'af:getState',
  setAccount: 'af:setAccount',
  connect: 'af:connect',
  disconnect: 'af:disconnect',
  setEnabled: 'af:setEnabled',
  setMessage: 'af:setMessage',
  clearLog: 'af:clearLog',
  event: 'af:event'
} as const

export interface AfApi {
  getState(): Promise<AfState>
  setAccount(id: string | null): Promise<AfState>
  connect(): Promise<AfState>
  disconnect(): Promise<AfState>
  setEnabled(on: boolean): Promise<AfState>
  setMessage(message: string): Promise<AfState>
  clearLog(): Promise<AfState>
  onEvent(cb: (s: AfState) => void): () => void
}
