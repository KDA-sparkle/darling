// Contract for the Guild Tag Changer module. Connects ONE selfbot account and
// rotates your active guild tag through a list, on a timer.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. The tag change is a REST PUT /users/@me/clan.

export type GtLink = 'offline' | 'connecting' | 'online' | 'error'

export interface GtLog {
  text: string
  at: number
  level: string
}

export interface GtAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GtTag {
  guildId: string
  name: string
}

export interface GtConfig {
  enabled: boolean
  intervalSeconds: number
  tags: GtTag[]
}

export interface GtState {
  link: GtLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: GtAccountRef[]
  config: GtConfig
  running: boolean
  currentIndex: number
  logs: GtLog[]
}

export const GT = {
  getState: 'gt:getState',
  setAccount: 'gt:setAccount',
  setConfig: 'gt:setConfig',
  connect: 'gt:connect',
  disconnect: 'gt:disconnect',
  start: 'gt:start',
  stop: 'gt:stop',
  applyNow: 'gt:applyNow',
  clearLog: 'gt:clearLog',
  event: 'gt:event'
} as const

export interface GtApi {
  getState(): Promise<GtState>
  setAccount(id: string | null): Promise<GtState>
  setConfig(patch: Partial<GtConfig>): Promise<GtState>
  connect(): Promise<GtState>
  disconnect(): Promise<GtState>
  start(): Promise<GtState>
  stop(): Promise<GtState>
  /** Apply one tag immediately (by index into the list). */
  applyNow(index: number): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<GtState>
  onEvent(cb: (s: GtState) => void): () => void
}
