// Contract for the GIF Forwarder module. Connects ONE selfbot account and
// forwards any message carrying a GIF link or .gif attachment to a channel.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type GfLink = 'offline' | 'connecting' | 'online' | 'error'

export interface GfLog {
  text: string
  at: number
  level: string
}

export interface GfAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GfConfig {
  enabled: boolean
  forwardChannelId: string
  includeAttachments: boolean
  includeSource: boolean
  ignoredChannelIds: string[]
}

export interface GfState {
  link: GfLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: GfAccountRef[]
  config: GfConfig
  forwarded: number
  logs: GfLog[]
}

export const GF = {
  getState: 'gf:getState',
  setAccount: 'gf:setAccount',
  setConfig: 'gf:setConfig',
  connect: 'gf:connect',
  disconnect: 'gf:disconnect',
  addIgnore: 'gf:addIgnore',
  removeIgnore: 'gf:removeIgnore',
  clearLog: 'gf:clearLog',
  event: 'gf:event'
} as const

export interface GfApi {
  getState(): Promise<GfState>
  setAccount(id: string | null): Promise<GfState>
  setConfig(patch: Partial<GfConfig>): Promise<GfState>
  connect(): Promise<GfState>
  disconnect(): Promise<GfState>
  addIgnore(channelId: string): Promise<GfState>
  removeIgnore(channelId: string): Promise<GfState>
  clearLog(): Promise<GfState>
  onEvent(cb: (s: GfState) => void): () => void
}
