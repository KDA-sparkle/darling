// Shared contract for the Bot Hub: one control surface for every real Discord
// *bot* the suite drives. It holds a shared vault of bot tokens (added once,
// stored OS-encrypted), shows each bot's live connection + profile (avatar,
// name, servers), and lets bot scripts (Greeter first) be switched on and off.
// Bots are NOT selfbots: they use official bot tokens over the gateway + REST,
// so there is no ToS/ban risk. Several scripts sharing one bot share ONE gateway
// connection through the hub, instead of each opening its own.

import type { BotModule, BotModuleId } from './botmodules'

export type BhLink = 'offline' | 'connecting' | 'live' | 'error'

/** A bot identity in the shared vault. The token lives encrypted on disk. */
export interface BhBotRef {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  botUserId: string | null
}

/** Live state of a bot's shared gateway connection (present when connected). */
export interface BhBotLive {
  id: string
  link: BhLink
  detail: string | null
  /** Servers the bot is in (known once its gateway is connected). */
  guilds: number
  /** Consumer ids holding this bot's connection open (scripts + panel preview). */
  users: string[]
  /** The panel is holding this bot connected on its own (profile preview). */
  previewing: boolean
}

export interface BhState {
  encryptionOk: boolean
  bots: BhBotRef[]
  /** botId -> live connection, only for bots currently connected. */
  live: Record<string, BhBotLive>
  /** botId -> the state of each module for this bot. */
  modules: Record<string, BotModule[]>
}

export const BH = {
  getState: 'bh:getState',
  addBot: 'bh:addBot',
  removeBot: 'bh:removeBot',
  setModule: 'bh:setModule',
  preview: 'bh:preview',
  unpreview: 'bh:unpreview',
  event: 'bh:event'
} as const

export interface BhApi {
  getState(): Promise<BhState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; bot?: BhBotRef }>
  removeBot(id: string): Promise<BhState>
  /** Switch a module on or off for one bot. */
  setModule(moduleId: BotModuleId, botId: string, on: boolean): Promise<BhState>
  /** Connect a bot on the panel's own hold, to show its live profile card. */
  preview(botId: string): Promise<BhState>
  /** Release the panel's preview hold on a bot. */
  unpreview(botId: string): Promise<BhState>
  onEvent(cb: (state: BhState) => void): () => void
}
