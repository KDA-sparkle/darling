// Contract for the Check VC module. Connects ONE selfbot account and tells you
// whether a given user is currently in a voice channel, and in which server.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Read-only.

export type CvLink = 'offline' | 'connecting' | 'online' | 'error'

export interface CvLog {
  text: string
  at: number
  level: string
}

export interface CvAccountRef {
  id: string
  label: string
  username: string | null
}

export interface CvResult {
  userId: string
  userTag: string | null
  inVoice: boolean
  guildName: string | null
  channelName: string | null
  channelId: string | null
  guildId: string | null
}

export interface CvState {
  link: CvLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: CvAccountRef[]
  result: CvResult | null
  checking: boolean
  logs: CvLog[]
}

export const CV = {
  getState: 'cv:getState',
  setAccount: 'cv:setAccount',
  connect: 'cv:connect',
  disconnect: 'cv:disconnect',
  check: 'cv:check',
  clearLog: 'cv:clearLog',
  event: 'cv:event'
} as const

export interface CvApi {
  getState(): Promise<CvState>
  setAccount(id: string | null): Promise<CvState>
  connect(): Promise<CvState>
  disconnect(): Promise<CvState>
  /** Check whether userId is in a voice channel. */
  check(userId: string): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<CvState>
  onEvent(cb: (s: CvState) => void): () => void
}
