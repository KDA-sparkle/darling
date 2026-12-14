// Contract for the Fake Pings module. Connects ONE selfbot account and marks a
// channel as unread with a chosen mention count, so the client shows a fake
// notification badge. RISKY: tweaks your read state, account risk.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

import type { MsgRef } from './msgLink'

export type FpLink = 'offline' | 'connecting' | 'online' | 'error'

export interface FpLog extends MsgRef {
  text: string
  at: number
  level: string
}

export interface FpAccountRef {
  id: string
  label: string
  username: string | null
}

export interface FpState {
  link: FpLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: FpAccountRef[]
  logs: FpLog[]
}

export const FP = {
  getState: 'fp:getState',
  setAccount: 'fp:setAccount',
  connect: 'fp:connect',
  disconnect: 'fp:disconnect',
  send: 'fp:send',
  clearLog: 'fp:clearLog',
  event: 'fp:event'
} as const

export interface FpApi {
  getState(): Promise<FpState>
  setAccount(id: string | null): Promise<FpState>
  connect(): Promise<FpState>
  disconnect(): Promise<FpState>
  /** Mark channelId as unread with `amount` fake mentions. */
  send(channelId: string, amount: number): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<FpState>
  onEvent(cb: (s: FpState) => void): () => void
}
