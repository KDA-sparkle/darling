// Contract for the Invite Lookup module. Fetches details about a Discord invite
// via the public API (GET /invites/{code}?with_counts&with_expiration). No token
// needed: the endpoint is public and unauthenticated → needsToken:false.

export interface IlLog {
  text: string
  at: number
  level: string
}

export interface IlInvite {
  code: string
  serverName: string
  serverId: string
  description: string | null
  iconUrl: string | null
  memberCount: number
  onlineCount: number
  verificationLevel: string
  boostCount: number
  boostTier: number
  inviterTag: string | null
  inviterId: string | null
  channelName: string | null
  channelType: string | null
  features: string[]
  serverTag: string | null
  expiresAt: string | null
}

export interface IlState {
  loading: boolean
  error: string | null
  result: IlInvite | null
  logs: IlLog[]
}

export const IL = {
  getState: 'il:getState',
  lookup: 'il:lookup',
  clearLog: 'il:clearLog',
  event: 'il:event'
} as const

export interface IlApi {
  getState(): Promise<IlState>
  lookup(code: string): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<IlState>
  onEvent(cb: (s: IlState) => void): () => void
}
