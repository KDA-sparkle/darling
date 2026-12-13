// Contract for the User Activity Tracker module. Connects ONE selfbot account and
// logs the activity of chosen users (messages sent / edited / deleted, reactions,
// voice join/leave) across the servers the account shares with them, optionally to
// a webhook. Drives a Discord *user* token through discord.js-selfbot-v13 (ToS,
// ban risk) → needsToken:true. Surveillance of other people.

import type { MsgRef } from './msgLink'

export type UatLink = 'offline' | 'connecting' | 'online' | 'error'

export interface UatLog {
  text: string
  at: number
  level: string
}

export interface UatAccountRef {
  id: string
  label: string
  username: string | null
}

export interface UatConfig {
  webhookUrl: string
  targets: string[]
  excludeServers: string[]
  trackMessages: boolean
  trackEdits: boolean
  trackDeletes: boolean
  trackReactions: boolean
  trackVoice: boolean
}

export type UatKind = 'message' | 'edit' | 'delete' | 'reaction' | 'voice'

/** Message/edit/delete/reaction kinds carry the link ids; voice has none. */
export interface UatEvent extends MsgRef {
  id: string
  userId: string
  userName: string
  kind: UatKind
  detail: string
  guildName: string
  at: number
}

export interface UatState {
  link: UatLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: UatAccountRef[]
  config: UatConfig
  events: UatEvent[]
  logs: UatLog[]
}

export const UAT = {
  getState: 'uat:getState',
  setAccount: 'uat:setAccount',
  setConfig: 'uat:setConfig',
  connect: 'uat:connect',
  disconnect: 'uat:disconnect',
  addTarget: 'uat:addTarget',
  removeTarget: 'uat:removeTarget',
  test: 'uat:test',
  clearFeed: 'uat:clearFeed',
  clearLog: 'uat:clearLog',
  event: 'uat:event'
} as const

export interface UatApi {
  getState(): Promise<UatState>
  setAccount(id: string | null): Promise<UatState>
  setConfig(patch: Partial<UatConfig>): Promise<UatState>
  connect(): Promise<UatState>
  disconnect(): Promise<UatState>
  addTarget(userId: string): Promise<UatState>
  removeTarget(userId: string): Promise<UatState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearFeed(): Promise<UatState>
  clearLog(): Promise<UatState>
  onEvent(cb: (s: UatState) => void): () => void
}
