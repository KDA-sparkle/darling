// Contract for the Typing Simulator module. Connects ONE selfbot account and keeps
// the "is typing…" indicator alive in a chosen channel for a set duration or until
// stopped. Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban
// risk) → needsToken:true.

export type TypLink = 'offline' | 'connecting' | 'online' | 'error'

export interface TypLog {
  text: string
  at: number
  level: string
}

export interface TypAccountRef {
  id: string
  label: string
  username: string | null
}

export interface TypRun {
  running: boolean
  channelId: string | null
  channelName: string | null
  forever: boolean
  endsAt: number | null
}

export interface TypState {
  link: TypLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: TypAccountRef[]
  run: TypRun
  logs: TypLog[]
}

export const TYP = {
  getState: 'typ:getState',
  setAccount: 'typ:setAccount',
  connect: 'typ:connect',
  disconnect: 'typ:disconnect',
  start: 'typ:start',
  stop: 'typ:stop',
  clearLog: 'typ:clearLog',
  event: 'typ:event'
} as const

export interface TypApi {
  getState(): Promise<TypState>
  setAccount(id: string | null): Promise<TypState>
  connect(): Promise<TypState>
  disconnect(): Promise<TypState>
  start(channelId: string, seconds: number): Promise<{ ok: boolean; error?: string }>
  stop(): Promise<TypState>
  clearLog(): Promise<TypState>
  onEvent(cb: (s: TypState) => void): () => void
}
