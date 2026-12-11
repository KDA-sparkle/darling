// Contract for the Global User Search module. Connects ONE selfbot account and
// looks up any user by ID, showing their public profile (banner, avatar, badges,
// theme colours, pronouns, bio, account age).
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. The profile is fetched over REST with the account token.

export type UsLink = 'offline' | 'connecting' | 'online' | 'error'

export interface UsLog {
  text: string
  at: number
  level: string
}

export interface UsAccountRef {
  id: string
  label: string
  username: string | null
}

export interface UsBadge {
  url: string
  description: string
}

export interface UsResult {
  userId: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  bannerUrl: string | null
  accentColor: string | null
  themeColors: string[] | null
  pronouns: string | null
  bio: string | null
  createdAt: number | null
  badges: UsBadge[]
  bot: boolean
}

export interface UsState {
  link: UsLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: UsAccountRef[]
  result: UsResult | null
  searching: boolean
  logs: UsLog[]
}

export const US = {
  getState: 'us:getState',
  setAccount: 'us:setAccount',
  connect: 'us:connect',
  disconnect: 'us:disconnect',
  search: 'us:search',
  clearLog: 'us:clearLog',
  event: 'us:event'
} as const

export interface UsApi {
  getState(): Promise<UsState>
  setAccount(id: string | null): Promise<UsState>
  connect(): Promise<UsState>
  disconnect(): Promise<UsState>
  search(userId: string): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<UsState>
  onEvent(cb: (s: UsState) => void): () => void
}
