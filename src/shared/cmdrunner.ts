// Contract for the Command Runner module ("Custom Command Runner"). Connects
// ONE selfbot account and, while active, sends a set of user-defined messages
// (bot commands or plain text) to their channels on individual timers, with a
// typing simulation and randomized jitter.
//
// Ported (scoped to the scheduled text/prefix runner) from the "Custom Command
// Runner" selfbot script. Slash-command internals, webhook logging and response
// capture were intentionally dropped.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type CrLink = 'offline' | 'connecting' | 'online' | 'error'

export interface CrAccountRef {
  id: string
  label: string
  username: string | null
}

export interface CrCommand {
  id: string
  label: string
  channelId: string
  /** The exact text to send, e.g. "!work" or "owo hunt" or any message. */
  text: string
  /** Base interval between sends, seconds. */
  intervalSec: number
  /** Extra random 0..jitter seconds added each time. */
  jitterSec: number
  /** Simulate typing before sending. */
  typing: boolean
  enabled: boolean
}

export interface CrStat {
  sent: number
  lastAt: number | null
}

export interface CrLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface CrConfig {
  commands: CrCommand[]
}

export interface CrState {
  link: CrLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: CrAccountRef[]
  enabled: boolean
  config: CrConfig
  stats: Record<string, CrStat>
  logs: CrLog[]
}

export const CR = {
  getState: 'cr:getState',
  setAccount: 'cr:setAccount',
  connect: 'cr:connect',
  disconnect: 'cr:disconnect',
  setEnabled: 'cr:setEnabled',
  setConfig: 'cr:setConfig',
  clearLog: 'cr:clearLog',
  event: 'cr:event'
} as const

export const CR_INTERVAL_FLOOR = 5
export const CR_MAX_COMMANDS = 40

export const CR_DEFAULT_CONFIG: CrConfig = {
  commands: []
}

export function newCrCommand(): CrCommand {
  return {
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    label: '',
    channelId: '',
    text: '',
    intervalSec: 300,
    jitterSec: 30,
    typing: true,
    enabled: true
  }
}

export interface CrApi {
  getState(): Promise<CrState>
  setAccount(id: string | null): Promise<CrState>
  connect(): Promise<CrState>
  disconnect(): Promise<CrState>
  setEnabled(on: boolean): Promise<CrState>
  setConfig(patch: Partial<CrConfig>): Promise<CrState>
  clearLog(): Promise<CrState>
  onEvent(cb: (s: CrState) => void): () => void
}
