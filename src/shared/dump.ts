// Contract for the Channel Export / Archive module ("Reworked Dump"). Connects
// ONE selfbot account and exports the message history of a channel, DM or group
// you can already read to local files (.txt and optional .html) in a folder on
// your machine. Nothing is sent to Discord: it only reads and writes to disk.
//
// Ported (scoped to export/archive) from the "Reworked Dump" selfbot script.
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type DuLink = 'offline' | 'connecting' | 'online' | 'error'

export interface DuAccountRef {
  id: string
  label: string
  username: string | null
}

export interface DuConfig {
  /** Channel / DM / group id to export. */
  channelId: string
  /** Max messages to export (0 = all available). */
  limit: number
  /** Also write an HTML transcript next to the .txt. */
  html: boolean
  /** Include attachment file names + URLs in the export. */
  attachments: boolean
}

export interface DuLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface DuProgress {
  running: boolean
  fetched: number
  lastPath: string | null
}

export interface DuState {
  link: DuLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: DuAccountRef[]
  config: DuConfig
  progress: DuProgress
  logs: DuLog[]
}

export const DU = {
  getState: 'du:getState',
  setAccount: 'du:setAccount',
  connect: 'du:connect',
  disconnect: 'du:disconnect',
  setConfig: 'du:setConfig',
  run: 'du:run',
  stop: 'du:stop',
  openFolder: 'du:openFolder',
  clearLog: 'du:clearLog',
  event: 'du:event'
} as const

export const DU_MAX_LIMIT = 100000

export const DU_DEFAULT_CONFIG: DuConfig = {
  channelId: '',
  limit: 1000,
  html: false,
  attachments: true
}

export interface DuApi {
  getState(): Promise<DuState>
  setAccount(id: string | null): Promise<DuState>
  connect(): Promise<DuState>
  disconnect(): Promise<DuState>
  setConfig(patch: Partial<DuConfig>): Promise<DuState>
  run(): Promise<DuState>
  stop(): Promise<DuState>
  openFolder(): Promise<DuState>
  clearLog(): Promise<DuState>
  onEvent(cb: (s: DuState) => void): () => void
}
