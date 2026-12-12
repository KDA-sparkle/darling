// Contract for the Timed Status module. Connects ONE selfbot account and rotates
// its Discord presence (online / idle / dnd / invisible) according to time ranges
// across the day. Drives a Discord *user* token through discord.js-selfbot-v13
// (ToS, ban risk) → needsToken:true.

export type TstLink = 'offline' | 'connecting' | 'online' | 'error'

export type TstStatus = 'online' | 'idle' | 'dnd' | 'invisible'

export interface TstLog {
  text: string
  at: number
  level: string
}

export interface TstAccountRef {
  id: string
  label: string
  username: string | null
}

export interface TstRule {
  id: string
  start: string // "HH:MM"
  end: string // "HH:MM"
  status: TstStatus
}

export interface TstConfig {
  enabled: boolean
  fallback: TstStatus
  rules: TstRule[]
}

export interface TstState {
  link: TstLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: TstAccountRef[]
  config: TstConfig
  currentStatus: TstStatus | null
  logs: TstLog[]
}

export const TST = {
  getState: 'tst:getState',
  setAccount: 'tst:setAccount',
  setConfig: 'tst:setConfig',
  connect: 'tst:connect',
  disconnect: 'tst:disconnect',
  addRule: 'tst:addRule',
  removeRule: 'tst:removeRule',
  clearLog: 'tst:clearLog',
  event: 'tst:event'
} as const

export interface TstApi {
  getState(): Promise<TstState>
  setAccount(id: string | null): Promise<TstState>
  setConfig(patch: Partial<TstConfig>): Promise<TstState>
  connect(): Promise<TstState>
  disconnect(): Promise<TstState>
  addRule(rule: Omit<TstRule, 'id'>): Promise<TstState>
  removeRule(id: string): Promise<TstState>
  clearLog(): Promise<TstState>
  onEvent(cb: (s: TstState) => void): () => void
}
