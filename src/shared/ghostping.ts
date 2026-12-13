// Contract for the Ghost Ping Logger module. Connects ONE selfbot account,
// caches messages, and when one that pinged you is deleted it posts an alert to
// a Discord webhook.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

import type { MsgRef } from './msgLink'

export type GpLink = 'offline' | 'connecting' | 'online' | 'error'

/** A log line; the optional ids (MsgRef) point at the logged message, for a clickable link. */
export interface GpLog extends MsgRef {
  text: string
  at: number
  level: string
}

export interface GpAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GpConfig {
  webhookUrl: string
  directMentions: boolean
  roleMentions: boolean
  everyoneMentions: boolean
  deletedDms: boolean
  mentionMe: boolean
}

export interface GpState {
  link: GpLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: GpAccountRef[]
  config: GpConfig
  caught: number
  logs: GpLog[]
}

export const GP = {
  getState: 'gp:getState',
  setAccount: 'gp:setAccount',
  setConfig: 'gp:setConfig',
  connect: 'gp:connect',
  disconnect: 'gp:disconnect',
  test: 'gp:test',
  clearLog: 'gp:clearLog',
  event: 'gp:event'
} as const

export interface GpApi {
  getState(): Promise<GpState>
  setAccount(id: string | null): Promise<GpState>
  setConfig(patch: Partial<GpConfig>): Promise<GpState>
  connect(): Promise<GpState>
  disconnect(): Promise<GpState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<GpState>
  onEvent(cb: (s: GpState) => void): () => void
}
