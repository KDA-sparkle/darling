// Contract for the DM Logger module. Connects ONE selfbot account and mirrors
// your incoming DMs (plus deleted / edited ones) to a Discord webhook.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. The webhook URL is posted to from the main process only.

import type { MsgRef } from './msgLink'

export type DlLink = 'offline' | 'connecting' | 'online' | 'error'

/** A log line; the optional ids (MsgRef) point at the logged message, for a clickable link. */
export interface DlLog extends MsgRef {
  text: string
  at: number
  level: string
}

export interface DlAccountRef {
  id: string
  label: string
  username: string | null
}

export interface DlConfig {
  webhookUrl: string
  logReceived: boolean
  logDeleted: boolean
  logEdited: boolean
  logSelf: boolean
  /** Ignore messages written by bots. */
  skipBots: boolean
}

export interface DlState {
  link: DlLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: DlAccountRef[]
  config: DlConfig
  logged: number
  logs: DlLog[]
}

export const DL = {
  getState: 'dl:getState',
  setAccount: 'dl:setAccount',
  setConfig: 'dl:setConfig',
  connect: 'dl:connect',
  disconnect: 'dl:disconnect',
  test: 'dl:test',
  clearLog: 'dl:clearLog',
  event: 'dl:event'
} as const

export interface DlApi {
  getState(): Promise<DlState>
  setAccount(id: string | null): Promise<DlState>
  setConfig(patch: Partial<DlConfig>): Promise<DlState>
  connect(): Promise<DlState>
  disconnect(): Promise<DlState>
  /** Send a test entry to the configured webhook. */
  test(): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<DlState>
  onEvent(cb: (s: DlState) => void): () => void
}
