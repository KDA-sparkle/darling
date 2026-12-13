// Contract for the ID Collector module ("ID Scraper"). Connects ONE selfbot
// account and, while active, logs the unique user IDs it SEES on the accounts it
// is connected to: message authors, mentioned users and members who join. Keeps
// per-day / per-hour counts and can export the collected list to a local file.
//
// Passive and observation-only: it never fetches a full member list and never
// sends anything to Discord. Ported (scoped to observed IDs) from the "ID
// Scraper" selfbot script.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type IdcLink = 'offline' | 'connecting' | 'online' | 'error'

export interface IdcAccountRef {
  id: string
  label: string
  username: string | null
}

export interface IdcConfig {
  /** Record message authors. */
  fromMessages: boolean
  /** Record mentioned users. */
  fromMentions: boolean
  /** Record members who join a server. */
  fromJoins: boolean
  /** Skip bot accounts. */
  skipBots: boolean
  /** Only record inside this server id (empty = everywhere). */
  guildId: string
}

export interface IdcCounts {
  total: number
  messages: number
  mentions: number
  joins: number
}

export interface IdcStat {
  id: string
  at: number
  source: 'message' | 'mention' | 'join'
  /** The message where the id was seen (message/mention sources), for a clickable link. */
  guildId?: string | null
  channelId?: string
  messageId?: string
}

export interface IdcLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface IdcState {
  link: IdcLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: IdcAccountRef[]
  enabled: boolean
  config: IdcConfig
  counts: IdcCounts
  todayTotal: number
  lastHour: number
  recent: IdcStat[]
  lastExport: string | null
  logs: IdcLog[]
}

export const IDC = {
  getState: 'idc:getState',
  setAccount: 'idc:setAccount',
  connect: 'idc:connect',
  disconnect: 'idc:disconnect',
  setEnabled: 'idc:setEnabled',
  setConfig: 'idc:setConfig',
  export: 'idc:export',
  openFolder: 'idc:openFolder',
  reset: 'idc:reset',
  clearLog: 'idc:clearLog',
  event: 'idc:event'
} as const

export const IDC_DEFAULT_CONFIG: IdcConfig = {
  fromMessages: true,
  fromMentions: true,
  fromJoins: true,
  skipBots: true,
  guildId: ''
}

export interface IdcApi {
  getState(): Promise<IdcState>
  setAccount(id: string | null): Promise<IdcState>
  connect(): Promise<IdcState>
  disconnect(): Promise<IdcState>
  setEnabled(on: boolean): Promise<IdcState>
  setConfig(patch: Partial<IdcConfig>): Promise<IdcState>
  export(): Promise<IdcState>
  openFolder(): Promise<IdcState>
  reset(): Promise<IdcState>
  clearLog(): Promise<IdcState>
  onEvent(cb: (s: IdcState) => void): () => void
}
