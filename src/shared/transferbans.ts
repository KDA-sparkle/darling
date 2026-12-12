// Contract for the Transfer Bans module. Connects ONE selfbot account, lists the
// guilds where it can manage bans, then copies every ban from a source guild to a
// target guild. Drives a Discord *user* token through discord.js-selfbot-v13
// (ToS, ban risk) → needsToken:true. Moderation helper.

export type TbLink = 'offline' | 'connecting' | 'online' | 'error'

export interface TbLog {
  text: string
  at: number
  level: string
}

export interface TbAccountRef {
  id: string
  label: string
  username: string | null
}

export interface TbGuild {
  id: string
  name: string
  canBan: boolean
}

export interface TbProgress {
  running: boolean
  done: number
  total: number
  ok: number
  failed: number
  sourceId: string | null
  targetId: string | null
}

export interface TbState {
  link: TbLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: TbAccountRef[]
  guilds: TbGuild[]
  progress: TbProgress
  logs: TbLog[]
}

export const TB = {
  getState: 'tb:getState',
  setAccount: 'tb:setAccount',
  connect: 'tb:connect',
  disconnect: 'tb:disconnect',
  refresh: 'tb:refresh',
  transfer: 'tb:transfer',
  cancel: 'tb:cancel',
  clearLog: 'tb:clearLog',
  event: 'tb:event'
} as const

export interface TbApi {
  getState(): Promise<TbState>
  setAccount(id: string | null): Promise<TbState>
  connect(): Promise<TbState>
  disconnect(): Promise<TbState>
  refresh(): Promise<TbState>
  transfer(sourceId: string, targetId: string): Promise<{ ok: boolean; error?: string }>
  cancel(): Promise<TbState>
  clearLog(): Promise<TbState>
  onEvent(cb: (s: TbState) => void): () => void
}
