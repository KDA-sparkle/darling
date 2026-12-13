// Contract for the Honeypot module. Connects ONE selfbot account, watches a set
// of "bait" channels and, when a non-whitelisted member posts in one, runs a
// chosen action (log / delete / timeout / kick / ban) and records the incident.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Defensive use: bait channels to catch raiders / spam bots.

export type HpLink = 'offline' | 'connecting' | 'online' | 'error'

export type HpAction = 'log' | 'delete' | 'timeout' | 'kick' | 'ban'

export interface HpLog {
  text: string
  at: number
  level: string
}

export interface HpAccountRef {
  id: string
  label: string
  username: string | null
}

export interface HpConfig {
  webhookUrl: string
  channels: string[]
  action: HpAction
  timeoutMinutes: number
  whitelistUsers: string[]
  whitelistRoles: string[]
  ignoreAdmins: boolean
}

export interface HpIncident {
  id: string
  userId: string
  userName: string
  channelId: string
  channelName: string
  guildName: string
  content: string
  action: HpAction
  ok: boolean
  at: number
  /** The bait message, for a clickable link (absent on old incidents). */
  guildId?: string
  messageId?: string
}

export interface HpState {
  link: HpLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: HpAccountRef[]
  config: HpConfig
  incidents: HpIncident[]
  triggered: number
  actioned: number
  logs: HpLog[]
}

export const HP = {
  getState: 'hp:getState',
  setAccount: 'hp:setAccount',
  setConfig: 'hp:setConfig',
  connect: 'hp:connect',
  disconnect: 'hp:disconnect',
  addChannel: 'hp:addChannel',
  removeChannel: 'hp:removeChannel',
  test: 'hp:test',
  clearIncidents: 'hp:clearIncidents',
  clearLog: 'hp:clearLog',
  event: 'hp:event'
} as const

export interface HpApi {
  getState(): Promise<HpState>
  setAccount(id: string | null): Promise<HpState>
  setConfig(patch: Partial<HpConfig>): Promise<HpState>
  connect(): Promise<HpState>
  disconnect(): Promise<HpState>
  addChannel(channelId: string): Promise<HpState>
  removeChannel(channelId: string): Promise<HpState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearIncidents(): Promise<HpState>
  clearLog(): Promise<HpState>
  onEvent(cb: (s: HpState) => void): () => void
}
