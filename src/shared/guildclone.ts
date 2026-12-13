// Contract for the Server Backup / Clone module. Connects ONE selfbot account
// and copies the STRUCTURE of a source server (roles, categories, channels,
// permission overwrites, optionally name + icon) into a target server you own.
// Ported (structure only, no message copying) from the "Server Cloner" selfbot
// script. Meant for duplicating or backing up a server you control.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. The target server is wiped and rebuilt, so only use a
// server you own.

export type GcLink = 'offline' | 'connecting' | 'online' | 'error'

export interface GcAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GcGuild {
  id: string
  name: string
  owner: boolean
}

export interface GcConfig {
  sourceId: string
  targetId: string
  /** Also copy the server name and icon. */
  cloneServerInfo: boolean
  /** Copy channel permission overwrites. */
  clonePerms: boolean
}

export interface GcLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface GcState {
  link: GcLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: GcAccountRef[]
  config: GcConfig
  running: boolean
  guilds: GcGuild[]
  logs: GcLog[]
}

export const GC = {
  getState: 'gc:getState',
  setAccount: 'gc:setAccount',
  connect: 'gc:connect',
  disconnect: 'gc:disconnect',
  setConfig: 'gc:setConfig',
  run: 'gc:run',
  stop: 'gc:stop',
  clearLog: 'gc:clearLog',
  event: 'gc:event'
} as const

export const GC_DEFAULT_CONFIG: GcConfig = {
  sourceId: '',
  targetId: '',
  cloneServerInfo: true,
  clonePerms: true
}

export interface GcApi {
  getState(): Promise<GcState>
  setAccount(id: string | null): Promise<GcState>
  connect(): Promise<GcState>
  disconnect(): Promise<GcState>
  setConfig(patch: Partial<GcConfig>): Promise<GcState>
  run(): Promise<GcState>
  stop(): Promise<GcState>
  clearLog(): Promise<GcState>
  onEvent(cb: (s: GcState) => void): () => void
}
