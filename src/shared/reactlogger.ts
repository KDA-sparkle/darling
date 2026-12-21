// Contract for the Reaction Logger module. Connects ONE selfbot account and logs
// reactions added (and optionally removed) either everywhere or only in a chosen
// set of channels, optionally to a webhook. Drives a Discord *user* token through
// discord.js-selfbot-v13 (ToS, ban risk) → needsToken:true.

import type { MsgRef } from './msgLink'

export type RlLink = 'offline' | 'connecting' | 'online' | 'error'

export type RlMode = 'all' | 'monitored'

export interface RlLog {
  text: string
  at: number
  level: string
}

export interface RlAccountRef {
  id: string
  label: string
  username: string | null
}

export interface RlConfig {
  webhookUrl: string
  mode: RlMode
  channels: string[]
  logRemove: boolean
  /** Ignore reactions made by bots. */
  skipBots: boolean
}

/** A reaction, on a real message: the link ids come from MsgRef. */
export interface RlEvent extends MsgRef {
  id: string
  userName: string
  emoji: string
  channelName: string
  guildName: string
  removed: boolean
  at: number
}

export interface RlState {
  link: RlLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: RlAccountRef[]
  config: RlConfig
  events: RlEvent[]
  logs: RlLog[]
}

export const RL = {
  getState: 'rl:getState',
  setAccount: 'rl:setAccount',
  setConfig: 'rl:setConfig',
  connect: 'rl:connect',
  disconnect: 'rl:disconnect',
  addChannel: 'rl:addChannel',
  removeChannel: 'rl:removeChannel',
  test: 'rl:test',
  clearFeed: 'rl:clearFeed',
  clearLog: 'rl:clearLog',
  event: 'rl:event'
} as const

export interface RlApi {
  getState(): Promise<RlState>
  setAccount(id: string | null): Promise<RlState>
  setConfig(patch: Partial<RlConfig>): Promise<RlState>
  connect(): Promise<RlState>
  disconnect(): Promise<RlState>
  addChannel(channelId: string): Promise<RlState>
  removeChannel(channelId: string): Promise<RlState>
  test(): Promise<{ ok: boolean; error?: string }>
  clearFeed(): Promise<RlState>
  clearLog(): Promise<RlState>
  onEvent(cb: (s: RlState) => void): () => void
}
