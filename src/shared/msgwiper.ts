// Contract for the Message Wiper module. Connects ONE selfbot account and, on
// demand, deletes YOUR OWN messages across a chosen scope: a single channel, a
// whole server, or all your DMs. Optional date window, a hard cap, a whitelist
// of channels to never touch, and careful rate-limited deletion.
//
// Ported (scoped, history-pagination approach) from the "Message Wiper" selfbot
// script. It only ever deletes messages authored by the connected account.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type MwLink = 'offline' | 'connecting' | 'online' | 'error'

export type MwScope = 'channel' | 'server' | 'dms'

export interface MwAccountRef {
  id: string
  label: string
  username: string | null
}

export interface MwConfig {
  scope: MwScope
  /** Channel id (scope 'channel') or server id (scope 'server'). */
  targetId: string
  /** Only delete messages before this date (YYYY-MM-DD, empty = no limit). */
  beforeDate: string
  /** Only delete messages after this date (YYYY-MM-DD, empty = no limit). */
  afterDate: string
  /** Hard cap on deletions (safety). */
  maxDeletes: number
  /** Channel ids to never touch. */
  whitelist: string[]
}

export interface MwProgress {
  running: boolean
  scanned: number
  deleted: number
  failed: number
  channelsDone: number
  channelsTotal: number
}

export interface MwLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface MwState {
  link: MwLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: MwAccountRef[]
  config: MwConfig
  progress: MwProgress
  logs: MwLog[]
}

export const MW = {
  getState: 'mw:getState',
  setAccount: 'mw:setAccount',
  connect: 'mw:connect',
  disconnect: 'mw:disconnect',
  setConfig: 'mw:setConfig',
  run: 'mw:run',
  stop: 'mw:stop',
  clearLog: 'mw:clearLog',
  event: 'mw:event'
} as const

export const MW_MAX_CAP = 100000

export const MW_DEFAULT_CONFIG: MwConfig = {
  scope: 'channel',
  targetId: '',
  beforeDate: '',
  afterDate: '',
  maxDeletes: 500,
  whitelist: []
}

export interface MwApi {
  getState(): Promise<MwState>
  setAccount(id: string | null): Promise<MwState>
  connect(): Promise<MwState>
  disconnect(): Promise<MwState>
  setConfig(patch: Partial<MwConfig>): Promise<MwState>
  /** `confirmed` is what the user agreed to: a different account or config is refused. */
  run(confirmed: { accountId: string | null; config: MwConfig }): Promise<MwState>
  stop(): Promise<MwState>
  clearLog(): Promise<MwState>
  onEvent(cb: (s: MwState) => void): () => void
}
