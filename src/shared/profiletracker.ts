// Contract for the Profile Tracker module. Connects ONE selfbot account and saves
// avatar changes of chosen users (old + new image) to disk.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. This watches other people's avatars (surveillance).

export type PtLink = 'offline' | 'connecting' | 'online' | 'error'

export interface PtLog {
  text: string
  at: number
  level: string
}

export interface PtAccountRef {
  id: string
  label: string
  username: string | null
}

export interface PtConfig {
  targets: string[]
}

export interface PtChange {
  id: string
  userId: string
  userName: string
  oldUrl: string | null
  newUrl: string | null
  at: number
}

export interface PtState {
  link: PtLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: PtAccountRef[]
  config: PtConfig
  changes: PtChange[]
  logs: PtLog[]
}

export const PT = {
  getState: 'pt:getState',
  setAccount: 'pt:setAccount',
  setConfig: 'pt:setConfig',
  connect: 'pt:connect',
  disconnect: 'pt:disconnect',
  addTarget: 'pt:addTarget',
  removeTarget: 'pt:removeTarget',
  reveal: 'pt:reveal',
  clearLog: 'pt:clearLog',
  event: 'pt:event'
} as const

export interface PtApi {
  getState(): Promise<PtState>
  setAccount(id: string | null): Promise<PtState>
  setConfig(patch: Partial<PtConfig>): Promise<PtState>
  connect(): Promise<PtState>
  disconnect(): Promise<PtState>
  addTarget(userId: string): Promise<PtState>
  removeTarget(userId: string): Promise<PtState>
  /** Open the saved-avatars folder in the OS file manager. */
  reveal(): Promise<{ ok: boolean }>
  clearLog(): Promise<PtState>
  onEvent(cb: (s: PtState) => void): () => void
}
