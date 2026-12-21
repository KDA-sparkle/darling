// Contract for the Status Tracker module. Connects ONE selfbot account and logs
// when chosen users change presence (online/idle/dnd/offline), optionally to a
// webhook. Simplified vs the original: no auto channel creation.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. This watches other people's presence (surveillance).

export type StLink = 'offline' | 'connecting' | 'online' | 'error'

export interface StLog {
  text: string
  at: number
  level: string
}

export interface StAccountRef {
  id: string
  label: string
  username: string | null
}

export interface StConfig {
  webhookUrl: string
  targets: string[]
  trackActivities: boolean
  /** Diagnostic mode: log WHY each presence event is kept or skipped (off-target,
   *  unchanged, throttled). Off by default so the log panel stays quiet. */
  verbose: boolean
}

export interface StEvent {
  id: string
  userId: string
  userName: string
  avatarUrl: string | null
  oldStatus: string
  newStatus: string
  at: number
}

export interface StState {
  link: StLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: StAccountRef[]
  config: StConfig
  events: StEvent[]
  logs: StLog[]
}

export const ST = {
  getState: 'st:getState',
  setAccount: 'st:setAccount',
  setConfig: 'st:setConfig',
  connect: 'st:connect',
  disconnect: 'st:disconnect',
  addTarget: 'st:addTarget',
  removeTarget: 'st:removeTarget',
  test: 'st:test',
  clearLog: 'st:clearLog',
  event: 'st:event'
} as const

export interface StApi {
  getState(): Promise<StState>
  setAccount(id: string | null): Promise<StState>
  setConfig(patch: Partial<StConfig>): Promise<StState>
  connect(): Promise<StState>
  disconnect(): Promise<StState>
  addTarget(userId: string): Promise<StState>
  removeTarget(userId: string): Promise<StState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<StState>
  onEvent(cb: (s: StState) => void): () => void
}
