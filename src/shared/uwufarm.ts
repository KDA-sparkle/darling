// Contract for the UwU Farm module. Connects ONE selfbot account and runs OwO
// bot commands (hunt / battle / daily / sell) on randomized, human-like timers
// in a chosen channel, with captcha detection that pauses the farm and alerts
// you, then auto-resumes once the captcha is cleared. Ported (focused core) from
// the "UwU Farm" selfbot script; the gambling/gem/xp automation is intentionally
// left out.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type UwLink = 'offline' | 'connecting' | 'online' | 'error'

export interface UwAccountRef {
  id: string
  label: string
  username: string | null
}

export interface UwConfig {
  /** Channel id where the OwO commands are sent. */
  channelId: string
  hunt: boolean
  battle: boolean
  daily: boolean
  sell: boolean
  /** Seconds between hunts (randomized lo..hi, floor 16). */
  huntLo: number
  huntHi: number
  battleLo: number
  battleHi: number
  /** Minutes between "sell all" runs. */
  sellEveryMin: number
  /** Use "owo hunt" (true) vs compact "owoh" (false). */
  prefixSpace: boolean
  /** Ping yourself in the log/alert when a captcha appears. */
  pingOnCaptcha: boolean
}

export interface UwCounts {
  hunt: number
  battle: number
  daily: number
  sell: number
}

export interface UwLog {
  level: 'info' | 'warn' | 'error' | 'captcha' | 'done'
  text: string
  at: number
}

export interface UwState {
  link: UwLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: UwAccountRef[]
  enabled: boolean
  /** Paused because a captcha was detected. */
  paused: boolean
  config: UwConfig
  counts: UwCounts
  startedAt: number | null
  logs: UwLog[]
}

export const UW = {
  getState: 'uw:getState',
  setAccount: 'uw:setAccount',
  connect: 'uw:connect',
  disconnect: 'uw:disconnect',
  setEnabled: 'uw:setEnabled',
  setConfig: 'uw:setConfig',
  resume: 'uw:resume',
  clearLog: 'uw:clearLog',
  event: 'uw:event'
} as const

export const UW_DEFAULT_CONFIG: UwConfig = {
  channelId: '',
  hunt: true,
  battle: true,
  daily: true,
  sell: true,
  huntLo: 18,
  huntHi: 21,
  battleLo: 18,
  battleHi: 21,
  sellEveryMin: 30,
  prefixSpace: true,
  pingOnCaptcha: true
}

export const UW_FLOOR_SECONDS = 16

export interface UwApi {
  getState(): Promise<UwState>
  setAccount(id: string | null): Promise<UwState>
  connect(): Promise<UwState>
  disconnect(): Promise<UwState>
  setEnabled(on: boolean): Promise<UwState>
  setConfig(patch: Partial<UwConfig>): Promise<UwState>
  resume(): Promise<UwState>
  clearLog(): Promise<UwState>
  onEvent(cb: (s: UwState) => void): () => void
}
