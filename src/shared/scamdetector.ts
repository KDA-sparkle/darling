// Contract for the Scam Detector module. Connects ONE selfbot account and watches
// for compromised-account raids: the same user posting attachments across many
// channels fast (fake MrBeast / Nitro QR scams). Can block / delete / kick / ban.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Defensive use.

export type SdLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SdLog {
  text: string
  at: number
  level: string
}

export interface SdAccountRef {
  id: string
  label: string
  username: string | null
}

export interface SdConfig {
  enabled: boolean
  minChannels: number
  windowSeconds: number
  minAttachments: number
  autoBlock: boolean
  autoDelete: boolean
  autoKick: boolean
  autoBan: boolean
}

export interface SdStats {
  scanned: number
  caught: number
  deleted: number
  blocked: number
  kicked: number
  banned: number
}

export interface SdIncident {
  id: string
  userId: string
  userName: string
  avatarUrl: string | null
  guildName: string
  channels: string[]
  actions: string
  at: number
}

export interface SdState {
  link: SdLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: SdAccountRef[]
  config: SdConfig
  stats: SdStats
  incidents: SdIncident[]
  logs: SdLog[]
}

export const SD = {
  getState: 'sd:getState',
  setAccount: 'sd:setAccount',
  setConfig: 'sd:setConfig',
  connect: 'sd:connect',
  disconnect: 'sd:disconnect',
  clearIncidents: 'sd:clearIncidents',
  clearLog: 'sd:clearLog',
  event: 'sd:event'
} as const

export interface SdApi {
  getState(): Promise<SdState>
  setAccount(id: string | null): Promise<SdState>
  setConfig(patch: Partial<SdConfig>): Promise<SdState>
  connect(): Promise<SdState>
  disconnect(): Promise<SdState>
  clearIncidents(): Promise<SdState>
  clearLog(): Promise<SdState>
  onEvent(cb: (s: SdState) => void): () => void
}
