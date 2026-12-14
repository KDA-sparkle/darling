// Contract for the Server Manager (Gestion) bot module. A real Discord *bot*
// (from the shared bot vault) runs moderation commands in your servers, with
// INDEPENDENT settings per server. Several bots can run at once, each with its
// own per-guild config. Inspired by the Crow Bots "Gestion" command set.
//
// Needs the privileged MESSAGE CONTENT intent (to read command text) and SERVER
// MEMBERS intent, both enabled in the Discord developer portal.
//
// Namespace prefix SVM / "svm:" to avoid clashing with the Server Manager
// selfbot module (servermgr, which already owns SM / "sm:").

import type { BhLink } from './bots'

/** A bot from the shared vault, as shown in this module. */
export interface SvmBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  link: BhLink
  detail: string | null
  guildCount: number
}

/** A guild the current bot is in. */
export interface SvmGuild {
  id: string
  name: string
  icon: string | null
  memberCount: number | null
}

/** A role or channel option for the pickers. */
export interface SvmOption {
  id: string
  name: string
}

/** Per-(bot, guild) moderation settings. */
export interface SvmGuildConfig {
  guildId: string
  /** Command prefix on this guild (default "+"). */
  prefix: string
  /** Whether the bot answers moderation commands on this guild. */
  enabled: boolean
  /** Roles allowed to use moderation commands, on top of admins and the owner. */
  modRoleIds: string[]
  /** Mute via a dedicated role; null uses Discord timeout instead. */
  muteRoleId: string | null
  /** Use Discord timeout for mutes (max 28 days) rather than the mute role. */
  useTimeout: boolean
  /** Channel sanctions are logged to, or null for no log. */
  logChannelId: string | null
  /** Max messages a single clear may delete. */
  clearLimit: number
}

export type SvmSanctionKind = 'warn' | 'mute' | 'unmute' | 'kick' | 'ban' | 'unban'

export interface SvmSanction {
  id: string
  kind: SvmSanctionKind
  targetId: string
  targetName: string
  reason: string | null
  modId: string
  modName: string
  at: number
}

export type SvmLogLevel = 'info' | 'ok' | 'warn' | 'error' | 'love'

export interface SvmLog {
  level: SvmLogLevel
  text: string
  guild: string | null
  at: number
}

export interface SvmState {
  /** Master switch: when on, every configured bot connects and listens. */
  running: boolean
  /** OS encryption available for the vault. */
  encryptionOk: boolean
  bots: SvmBot[]
  /** The bot the page is currently showing. */
  currentBotId: string | null
  /** Guilds of the current bot. */
  guilds: SvmGuild[]
  /** Per-guild configs of the current bot. */
  configs: SvmGuildConfig[]
  logs: SvmLog[]
}

export interface SvmResult {
  ok: boolean
  error?: string
  bot?: SvmBot
}

export const SVM = {
  getState: 'svm:getState',
  setBot: 'svm:setBot',
  addBot: 'svm:addBot',
  removeBot: 'svm:removeBot',
  setGuildConfig: 'svm:setGuildConfig',
  listRoles: 'svm:listRoles',
  listChannels: 'svm:listChannels',
  getSanctions: 'svm:getSanctions',
  start: 'svm:start',
  stop: 'svm:stop',
  clearLogs: 'svm:clearLogs',
  event: 'svm:event'
} as const

export interface ServerModApi {
  getState(): Promise<SvmState>
  setBot(botId: string): Promise<SvmState>
  addBot(label: string, token: string): Promise<SvmResult>
  removeBot(botId: string): Promise<SvmState>
  setGuildConfig(botId: string, guildId: string, patch: Partial<SvmGuildConfig>): Promise<SvmState>
  listRoles(botId: string, guildId: string): Promise<SvmOption[]>
  listChannels(botId: string, guildId: string): Promise<SvmOption[]>
  getSanctions(botId: string, guildId: string, userId: string): Promise<SvmSanction[]>
  start(): Promise<SvmState>
  stop(): Promise<SvmState>
  clearLogs(): Promise<SvmState>
  onEvent(cb: (s: SvmState) => void): () => void
}

export const SVM_DEFAULT_CONFIG = (guildId: string): SvmGuildConfig => ({
  guildId,
  prefix: '+',
  enabled: false,
  modRoleIds: [],
  muteRoleId: null,
  useTimeout: true,
  logChannelId: null,
  clearLimit: 100
})
