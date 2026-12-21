// Contract for the Server Message Logger module. Connects ONE selfbot account and
// mirrors deleted / edited / bulk-deleted messages from chosen servers (and
// optionally DMs) to a Discord webhook, with attachment names.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Server-side counterpart of the DM Logger.

import type { MsgRef } from './msgLink'

export type MlLink = 'offline' | 'connecting' | 'online' | 'error'

/** A log line; the optional ids (MsgRef) point at the logged message, for a clickable link. */
export interface MlLog extends MsgRef {
  text: string
  at: number
  level: string
}

export interface MlAccountRef {
  id: string
  label: string
  username: string | null
}

export interface MlServer {
  id: string
  name: string
}

export interface MlConfig {
  webhookUrl: string
  logDeleted: boolean
  logEdited: boolean
  logBulk: boolean
  includeDms: boolean
  /** Ignore messages authored by bots (on by default): bots editing/deleting
   *  their own messages are the main source of log spam. */
  skipBots: boolean
  /** Diagnostic mode: log WHY each event is kept or skipped (unwatched server,
   *  bot author, self, unchanged). Off by default so the log panel stays quiet. */
  verbose: boolean
}

export interface MlState {
  link: MlLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: MlAccountRef[]
  config: MlConfig
  servers: MlServer[]
  logged: number
  logs: MlLog[]
}

export const ML = {
  getState: 'ml:getState',
  setAccount: 'ml:setAccount',
  setConfig: 'ml:setConfig',
  connect: 'ml:connect',
  disconnect: 'ml:disconnect',
  addServer: 'ml:addServer',
  removeServer: 'ml:removeServer',
  test: 'ml:test',
  clearLog: 'ml:clearLog',
  event: 'ml:event'
} as const

export interface MlApi {
  getState(): Promise<MlState>
  setAccount(id: string | null): Promise<MlState>
  setConfig(patch: Partial<MlConfig>): Promise<MlState>
  connect(): Promise<MlState>
  disconnect(): Promise<MlState>
  addServer(serverId: string): Promise<MlState>
  removeServer(serverId: string): Promise<MlState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<MlState>
  onEvent(cb: (s: MlState) => void): () => void
}
