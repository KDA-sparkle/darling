// Contract for the Session Guard module. Connects ONE selfbot account and polls
// Discord's active login sessions (/auth/sessions). Any session that is not on
// the trusted list raises an alert (dry-run) or is force-logged-out (enforce).
// Ported from the "Session Guard" selfbot script, minus the stored-TOTP-secret
// auto-MFA (storing a 2FA secret on disk is an unacceptable risk); MFA-blocked
// logouts are completed with a one-shot code you type in, nothing is stored.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Acts only on the user's OWN account sessions.

export type SgLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SgAccountRef {
  id: string
  label: string
  username: string | null
}

export interface SgSession {
  hash: string
  platform: string
  os: string
  location: string
  client: string
  lastUsed: string
  current: boolean
  trusted: boolean
}

export interface SgHistory {
  action: string
  desc: string
  hash: string
  at: number
}

export interface SgLog {
  level: 'info' | 'warn' | 'error' | 'alert' | 'done'
  text: string
  at: number
}

export interface SgConfig {
  /** false = alert only (dry-run); true = actually log sessions out. */
  enforce: boolean
  /** Poll interval in seconds (min 10). */
  interval: number
}

export interface SgState {
  link: SgLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: SgAccountRef[]
  /** The guard poll loop is running. */
  enabled: boolean
  config: SgConfig
  trusted: string[]
  /** Last fetched session list. */
  sessions: SgSession[]
  history: SgHistory[]
  /** A logout is waiting for a one-shot MFA code. */
  pendingMfa: boolean
  logs: SgLog[]
}

export const SG = {
  getState: 'sg:getState',
  setAccount: 'sg:setAccount',
  connect: 'sg:connect',
  disconnect: 'sg:disconnect',
  setEnabled: 'sg:setEnabled',
  setConfig: 'sg:setConfig',
  listSessions: 'sg:listSessions',
  trust: 'sg:trust',
  untrust: 'sg:untrust',
  trustAll: 'sg:trustAll',
  untrustAll: 'sg:untrustAll',
  submitMfa: 'sg:submitMfa',
  clearHistory: 'sg:clearHistory',
  clearLog: 'sg:clearLog',
  event: 'sg:event'
} as const

export const SG_DEFAULT_CONFIG: SgConfig = {
  enforce: false,
  interval: 30
}

export interface SgApi {
  getState(): Promise<SgState>
  setAccount(id: string | null): Promise<SgState>
  connect(): Promise<SgState>
  disconnect(): Promise<SgState>
  setEnabled(on: boolean): Promise<SgState>
  setConfig(patch: Partial<SgConfig>): Promise<SgState>
  listSessions(): Promise<SgState>
  trust(hash: string): Promise<SgState>
  untrust(hash: string): Promise<SgState>
  trustAll(): Promise<SgState>
  untrustAll(): Promise<SgState>
  submitMfa(code: string): Promise<SgState>
  clearHistory(): Promise<SgState>
  clearLog(): Promise<SgState>
  onEvent(cb: (s: SgState) => void): () => void
}
