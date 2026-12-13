// Contract for the Server Analytics module. Connects ONE selfbot account and,
// on demand, takes a read-only snapshot of a chosen server: members, channels
// by type, roles, boosts, emojis, age, etc. Read-only (no actions). Drives a
// Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk) →
// needsToken:true.

export type SanLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SanLog {
  text: string
  at: number
  level: string
}

export interface SanAccountRef {
  id: string
  label: string
  username: string | null
}

export interface SanGuild {
  id: string
  name: string
}

/** Channel counts by kind for the analyzed server. */
export interface SanChannels {
  text: number
  voice: number
  category: number
  announcement: number
  forum: number
  stage: number
  other: number
}

/** A read-only analytics snapshot of one server. */
export interface SanReport {
  guildId: string
  guildName: string
  iconUrl: string | null
  ownerTag: string | null
  memberCount: number
  createdAt: number
  premiumTier: number
  boosts: number
  roles: number
  emojis: number
  stickers: number
  verificationLevel: number
  channels: SanChannels
  channelTotal: number
  /** When this snapshot was taken (ms). */
  at: number
}

export interface SanConfig {
  selectedGuildId: string
}

export interface SanState {
  link: SanLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: SanAccountRef[]
  guilds: SanGuild[]
  config: SanConfig
  report: SanReport | null
  analyzing: boolean
  logs: SanLog[]
}

export const SAN = {
  getState: 'san:getState',
  setAccount: 'san:setAccount',
  setConfig: 'san:setConfig',
  connect: 'san:connect',
  disconnect: 'san:disconnect',
  refresh: 'san:refresh',
  analyze: 'san:analyze',
  clearLog: 'san:clearLog',
  event: 'san:event'
} as const

export interface SanApi {
  getState(): Promise<SanState>
  setAccount(id: string | null): Promise<SanState>
  setConfig(patch: Partial<SanConfig>): Promise<SanState>
  connect(): Promise<SanState>
  disconnect(): Promise<SanState>
  refresh(): Promise<SanState>
  analyze(guildId: string): Promise<SanState>
  clearLog(): Promise<SanState>
  onEvent(cb: (s: SanState) => void): () => void
}
