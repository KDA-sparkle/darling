// Contract for the Auto Delete module. Connects ONE selfbot account and deletes
// YOUR OWN messages a set number of seconds after you send them, with a global
// default delay and optional per-channel overrides. Ported from the "Auto
// Delete" selfbot script (which used a <p>ad <time> command).
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type AdLink = 'offline' | 'connecting' | 'online' | 'error'

export interface AdAccountRef {
  id: string
  label: string
  username: string | null
}

/** A per-channel override: messages in this channel use `seconds` instead. */
export interface AdOverride {
  channelId: string
  seconds: number
}

export interface AdLog {
  channelId: string
  preview: string
  seconds: number
  at: number
}

export interface AdConfig {
  /** Default delay in seconds before deleting your messages (0 = off). */
  seconds: number
  /** Only delete in these channel ids (empty = everywhere). */
  overrides: AdOverride[]
  /** Skip messages that contain an attachment. */
  keepAttachments: boolean
}

export interface AdState {
  link: AdLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: AdAccountRef[]
  enabled: boolean
  config: AdConfig
  deletedCount: number
  pending: number
  logs: AdLog[]
}

export const AD = {
  getState: 'ad:getState',
  setAccount: 'ad:setAccount',
  connect: 'ad:connect',
  disconnect: 'ad:disconnect',
  setEnabled: 'ad:setEnabled',
  setConfig: 'ad:setConfig',
  clearLog: 'ad:clearLog',
  event: 'ad:event'
} as const

export const AD_DEFAULT_CONFIG: AdConfig = {
  seconds: 60,
  overrides: [],
  keepAttachments: false
}

export interface AdApi {
  getState(): Promise<AdState>
  setAccount(id: string | null): Promise<AdState>
  connect(): Promise<AdState>
  disconnect(): Promise<AdState>
  setEnabled(on: boolean): Promise<AdState>
  setConfig(patch: Partial<AdConfig>): Promise<AdState>
  clearLog(): Promise<AdState>
  onEvent(cb: (s: AdState) => void): () => void
}
