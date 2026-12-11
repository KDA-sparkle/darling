// Contract for the Auto DM Closer module. Connects ONE selfbot account and,
// while enabled, closes (or blocks) incoming DMs from a managed list of users.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type DcLink = 'offline' | 'connecting' | 'online' | 'error'
export type DcAction = 'close' | 'block'

export interface DcLog {
  text: string
  at: number
  level: string
}

export interface DcAccountRef {
  id: string
  label: string
  username: string | null
}

export interface DcEntry {
  id: string
  username: string | null
}

export interface DcState {
  link: DcLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: DcAccountRef[]
  enabled: boolean
  /** What to do when a listed user DMs: close the DM or block them. */
  action: DcAction
  entries: DcEntry[]
  closed: number
  logs: DcLog[]
}

export const DC = {
  getState: 'dc:getState',
  setAccount: 'dc:setAccount',
  connect: 'dc:connect',
  disconnect: 'dc:disconnect',
  setEnabled: 'dc:setEnabled',
  setAction: 'dc:setAction',
  addEntry: 'dc:addEntry',
  removeEntry: 'dc:removeEntry',
  closeNow: 'dc:closeNow',
  clearLog: 'dc:clearLog',
  event: 'dc:event'
} as const

export interface DcApi {
  getState(): Promise<DcState>
  setAccount(id: string | null): Promise<DcState>
  connect(): Promise<DcState>
  disconnect(): Promise<DcState>
  setEnabled(on: boolean): Promise<DcState>
  setAction(action: DcAction): Promise<DcState>
  addEntry(userId: string): Promise<DcState>
  removeEntry(userId: string): Promise<DcState>
  /** Apply the action to a user right now. */
  closeNow(userId: string): Promise<DcState>
  clearLog(): Promise<DcState>
  onEvent(cb: (s: DcState) => void): () => void
}
