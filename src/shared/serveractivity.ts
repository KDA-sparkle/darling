// Contract for the Server Activity Viewer module. Connects ONE selfbot account and
// streams live events of a chosen server (joins, leaves, bans, messages, channels,
// roles), optionally to a webhook. Drives a Discord *user* token through
// discord.js-selfbot-v13 (ToS, ban risk) → needsToken:true.

import type { MsgRef } from './msgLink'

export type SavLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SavLog {
  text: string
  at: number
  level: string
}

export interface SavAccountRef {
  id: string
  label: string
  username: string | null
}

export interface SavGuild {
  id: string
  name: string
}

export interface SavConfig {
  serverId: string
  webhookUrl: string
  trackJoins: boolean
  trackLeaves: boolean
  trackBans: boolean
  trackMessages: boolean
  trackChannels: boolean
  trackRoles: boolean
}

export type SavKind = 'join' | 'leave' | 'ban' | 'message' | 'edit' | 'delete' | 'channel' | 'role'

/** Message kinds (message/edit/delete) carry the link ids; the others have none. */
export interface SavEvent extends MsgRef {
  id: string
  kind: SavKind
  actor: string
  detail: string
  at: number
}

export interface SavState {
  link: SavLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: SavAccountRef[]
  guilds: SavGuild[]
  config: SavConfig
  events: SavEvent[]
  logs: SavLog[]
}

export const SAV = {
  getState: 'sav:getState',
  setAccount: 'sav:setAccount',
  setConfig: 'sav:setConfig',
  connect: 'sav:connect',
  disconnect: 'sav:disconnect',
  refresh: 'sav:refresh',
  test: 'sav:test',
  clearFeed: 'sav:clearFeed',
  clearLog: 'sav:clearLog',
  event: 'sav:event'
} as const

export interface SavApi {
  getState(): Promise<SavState>
  setAccount(id: string | null): Promise<SavState>
  setConfig(patch: Partial<SavConfig>): Promise<SavState>
  connect(): Promise<SavState>
  disconnect(): Promise<SavState>
  refresh(): Promise<SavState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearFeed(): Promise<SavState>
  clearLog(): Promise<SavState>
  onEvent(cb: (s: SavState) => void): () => void
}
