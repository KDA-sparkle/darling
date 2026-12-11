// Contract for the Bot Checker module. Connects ONE selfbot account, lists the
// guilds it is in, and scans a chosen guild for every bot: roles, key
// permissions, admin flag, status, avatar, created/joined dates.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Read-only: it never changes the server.

export type BcLink = 'offline' | 'connecting' | 'online' | 'error'

export interface BcLog {
  text: string
  at: number
  level: string
}

export interface BcAccountRef {
  id: string
  label: string
  username: string | null
}

export interface BcGuildRef {
  id: string
  name: string
  icon: string | null
}

export interface BcBot {
  id: string
  name: string
  tag: string
  avatar: string | null
  isAdmin: boolean
  topRole: string
  roles: string[]
  permissions: string[]
  status: string
  joinedAt: string | null
  createdAt: string | null
}

export interface BcState {
  link: BcLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: BcAccountRef[]
  guilds: BcGuildRef[]
  guildId: string | null
  bots: BcBot[]
  scanning: boolean
  logs: BcLog[]
}

export const BC = {
  getState: 'bc:getState',
  setAccount: 'bc:setAccount',
  connect: 'bc:connect',
  disconnect: 'bc:disconnect',
  scan: 'bc:scan',
  clearLog: 'bc:clearLog',
  event: 'bc:event'
} as const

export interface BcApi {
  getState(): Promise<BcState>
  setAccount(id: string | null): Promise<BcState>
  connect(): Promise<BcState>
  disconnect(): Promise<BcState>
  /** Scan the given guild for bots. */
  scan(guildId: string): Promise<{ ok: boolean; error?: string; count?: number }>
  clearLog(): Promise<BcState>
  onEvent(cb: (s: BcState) => void): () => void
}
