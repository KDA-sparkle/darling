// Contract for the Emoji Copier module. Connects ONE selfbot account and copies
// custom emojis from one server you are in to another where you can manage emojis.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export type EcLink = 'offline' | 'connecting' | 'online' | 'error'

export type EcMode = 'all' | 'static' | 'animated'

export interface EcLog {
  text: string
  at: number
  level: string
}

export interface EcAccountRef {
  id: string
  label: string
  username: string | null
}

export interface EcGuildRef {
  id: string
  name: string
  emojiCount: number
  canManage: boolean
}

export interface EcProgress {
  done: number
  total: number
  copied: number
  skipped: number
  failed: number
}

export interface EcState {
  link: EcLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: EcAccountRef[]
  guilds: EcGuildRef[]
  copying: boolean
  progress: EcProgress | null
  logs: EcLog[]
}

export const EC = {
  getState: 'ec:getState',
  setAccount: 'ec:setAccount',
  connect: 'ec:connect',
  disconnect: 'ec:disconnect',
  copy: 'ec:copy',
  cancel: 'ec:cancel',
  clearLog: 'ec:clearLog',
  event: 'ec:event'
} as const

export interface EcApi {
  getState(): Promise<EcState>
  setAccount(id: string | null): Promise<EcState>
  connect(): Promise<EcState>
  disconnect(): Promise<EcState>
  copy(opts: { sourceId: string; targetId: string; mode: EcMode }): Promise<{ ok: boolean; error?: string }>
  cancel(): Promise<EcState>
  clearLog(): Promise<EcState>
  onEvent(cb: (s: EcState) => void): () => void
}
