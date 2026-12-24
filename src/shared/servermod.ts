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
  /** Whether Gestion runs this particular bot (per-bot switch). */
  enabled: boolean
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

export type SvmPunishAction = 'mute' | 'kick' | 'ban'

/** Level of an antiraid protection. "max" ignores the whitelist. */
export type SvmGuardLevel = 'off' | 'on' | 'max'

/** Punishment applied to a member who trips an antiraid protection. */
export type SvmRaidAction = 'derank' | 'kick' | 'ban'

/** The anti-abuse protections, each independently off/on/max. */
export type SvmRaidFn =
  | 'antiupdate'
  | 'antichannel'
  | 'antirole'
  | 'antiwebhook'
  | 'antiunban'
  | 'antibot'
  | 'antiban'
  | 'antieveryone'
  | 'antideco'

export const SVM_RAID_FNS: SvmRaidFn[] = [
  'antiupdate',
  'antichannel',
  'antirole',
  'antiwebhook',
  'antiunban',
  'antibot',
  'antiban',
  'antieveryone',
  'antideco'
]

/** A sanction applied automatically once a strike threshold is reached. */
export interface SvmPunishment {
  strikes: number
  action: SvmPunishAction
  /** For mute/ban: how long, in ms; null = permanent. */
  durationMs: number | null
}

/** Per-(bot, guild) moderation + automod settings. */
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

  // ---- automod ----
  antispam: boolean
  /** Messages within antispamWindow seconds that trigger antispam. */
  antispamCount: number
  antispamWindow: number
  antilink: boolean
  /** "invite" catches only Discord invites, "all" catches any URL. */
  antilinkMode: 'invite' | 'all'
  antimassmention: boolean
  /** Mentions in a single message that trigger antimassmention. */
  antimassmentionCount: number
  antibadword: boolean
  badwords: string[]

  // ---- server tools (optional, back-compat) ----
  /** channelId -> emojis the bot auto-reacts with on every new message there. */
  autoreacts?: Record<string, string[]>
  /** Per-channel antispam override: true = force on, false = force off, absent = follow guild. */
  antispamOverrides?: Record<string, boolean>
  /** Per-channel antilink override: true = force on, false = force off, absent = follow guild. */
  antilinkOverrides?: Record<string, boolean>
  /** Per-channel public-commands override: true = allow, false = deny, absent = follow guild. */
  publicOverrides?: Record<string, boolean>
  /** Auto-crosspost messages sent in announcement channels. */
  autopublish?: boolean
  /** Delete the invoking command message after this many seconds (0 = immediately); absent = off. */
  autodeleteCmdSec?: number

  // ---- strike -> punish ----
  /** Window, in seconds, over which strikes accumulate. */
  strikeWindow: number
  /** Strikes added per kind of automod violation. */
  strikeWeights: { spam: number; link: number; mention: number; badword: number }
  /** Ladder of punishments, applied at rising strike counts. */
  punishments: SvmPunishment[]

  // ---- antiraid ----
  /** Kick waves of joiners when too many arrive at once. */
  antitoken: boolean
  /** Full lockdown: kick everyone who joins, whatever the rate. */
  antitokenLock: boolean
  /** Joins within antitokenWindow seconds that trip antitoken. */
  antitokenCount: number
  antitokenWindow: number
  /** Minimum account age to join, in ms; null = no check. */
  creationLimitMs: number | null
  /** Per-protection level (off/on/max). */
  raid: Record<SvmRaidFn, SvmGuardLevel>
  /** antirole / blrank scope: only dangerous perms, or all roles. */
  antiroleScope: 'danger' | 'all'
  blrankScope: 'danger' | 'all'
  /** Rate thresholds for the counted protections (<count> per <window> s). */
  antibanCount: number
  antibanWindow: number
  antieveryoneCount: number
  antieveryoneWindow: number
  antidecoCount: number
  antidecoWindow: number
  /** Blacklist-rank: these members may never receive roles. */
  blrank: SvmGuardLevel
  blrankIds: string[]
  /** Members/roles exempt from antiraid (not from "max" protections). */
  whitelistIds: string[]
  /** Punishment per protection (derank/kick/ban). */
  raidPunish: Record<SvmRaidFn, SvmRaidAction>
  /** Channel antiraid actions are logged to, or null. */
  raidLogChannelId: string | null
  /** Roles pinged when a raid is detected. */
  raidPingRoleIds: string[]

  // ---- logs ----
  /** Moderation actions (kick/ban/timeout/role/channel edits...). */
  modLogChannelId: string | null
  /** Deleted and edited messages. */
  messageLogChannelId: string | null
  /** Diagnostic: log (to the bot's log panel in the app) why each message event
   *  is kept or skipped. Off by default. */
  messageLogVerbose: boolean
  /** Voice joins / leaves / moves. */
  voiceLogChannelId: string | null
  /** Role grants / removals on members. */
  roleLogChannelId: string | null
  /** New and lost server boosts. */
  boostLogChannelId: string | null
  /** Channels excluded from message and voice logs. */
  noLogChannelIds: string[]
  /** Post a celebratory embed when someone boosts. */
  boostEmbed: boolean
  /** Custom boost embed text; {user} and {guild} are substituted. */
  boostEmbedText: string

  // ---- community & tools ----
  /** Embed accent colour for this guild's bot messages. */
  embedColor: number
  /** Let non-staff use the "public" utility commands. */
  publicCommands: boolean
  /** Roles never stripped by derank (and antiraid derank). */
  noderankRoleIds: string[]
  /** Channels where only images/attachments are allowed (selfie channels). */
  picOnlyChannelIds: string[]
  /** Where suggestions are posted, or null. */
  suggestionChannelId: string | null
  /** "Join to create" hub voice channel for temp voice, or null. */
  tempvocHubId: string | null

  // ---- join / leave (optional, back-compat) ----
  /** Welcome message posted when a member joins; {user} {username} {server} {count} are substituted. */
  joinMessage?: string | null
  /** Channel the welcome message is posted in, or null. */
  joinChannelId?: string | null
  /** Roles automatically granted on join (autorole). */
  joinRoleIds?: string[]
  /** Private welcome DM sent to the joiner; same placeholders as joinMessage. */
  joinDm?: string | null
  /** Goodbye message posted when a member leaves; {user} {username} {server} are substituted. */
  leaveMessage?: string | null
  /** Channel the goodbye message is posted in, or null. */
  leaveChannelId?: string | null
}

export const SVM_DEFAULT_RAID = (): Record<SvmRaidFn, SvmGuardLevel> => ({
  antiupdate: 'off',
  antichannel: 'off',
  antirole: 'off',
  antiwebhook: 'off',
  antiunban: 'off',
  antibot: 'off',
  antiban: 'off',
  antieveryone: 'off',
  antideco: 'off'
})

export const SVM_DEFAULT_RAID_PUNISH = (): Record<SvmRaidFn, SvmRaidAction> => ({
  antiupdate: 'derank',
  antichannel: 'derank',
  antirole: 'derank',
  antiwebhook: 'derank',
  antiunban: 'derank',
  antibot: 'kick',
  antiban: 'derank',
  antieveryone: 'derank',
  antideco: 'derank'
})

export const SVM_DEFAULT_PUNISHMENTS = (): SvmPunishment[] => [
  { strikes: 3, action: 'mute', durationMs: 10 * 60_000 },
  { strikes: 5, action: 'kick', durationMs: null },
  { strikes: 7, action: 'ban', durationMs: null }
]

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
  setBotEnabled: 'svm:setBotEnabled',
  listRoles: 'svm:listRoles',
  listChannels: 'svm:listChannels',
  getSanctions: 'svm:getSanctions',
  runCommand: 'svm:runCommand',
  start: 'svm:start',
  stop: 'svm:stop',
  clearLogs: 'svm:clearLogs',
  event: 'svm:event'
} as const

/** The full command reference, grouped, for the dashboard console. */
export interface SvmCommandGroup {
  title: string
  commands: string[]
}

export interface ServerModApi {
  getState(): Promise<SvmState>
  setBot(botId: string): Promise<SvmState>
  addBot(label: string, token: string): Promise<SvmResult>
  removeBot(botId: string): Promise<SvmState>
  setGuildConfig(botId: string, guildId: string, patch: Partial<SvmGuildConfig>): Promise<SvmState>
  setBotEnabled(botId: string, enabled: boolean): Promise<SvmState>
  listRoles(botId: string, guildId: string): Promise<SvmOption[]>
  listChannels(botId: string, guildId: string): Promise<SvmOption[]>
  getSanctions(botId: string, guildId: string, userId: string): Promise<SvmSanction[]>
  /** Run any bot command from the app, as the owner, in the given channel. */
  runCommand(botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult>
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
  clearLimit: 100,
  antispam: false,
  antispamCount: 5,
  antispamWindow: 5,
  antilink: false,
  antilinkMode: 'invite',
  antimassmention: false,
  antimassmentionCount: 8,
  antibadword: false,
  badwords: [],
  strikeWindow: 3600,
  strikeWeights: { spam: 1, link: 1, mention: 1, badword: 1 },
  punishments: SVM_DEFAULT_PUNISHMENTS(),
  antitoken: false,
  antitokenLock: false,
  antitokenCount: 10,
  antitokenWindow: 10,
  creationLimitMs: null,
  raid: SVM_DEFAULT_RAID(),
  antiroleScope: 'danger',
  blrankScope: 'all',
  antibanCount: 3,
  antibanWindow: 3600,
  antieveryoneCount: 3,
  antieveryoneWindow: 3600,
  antidecoCount: 5,
  antidecoWindow: 60,
  blrank: 'off',
  blrankIds: [],
  whitelistIds: [],
  raidPunish: SVM_DEFAULT_RAID_PUNISH(),
  raidLogChannelId: null,
  raidPingRoleIds: [],
  modLogChannelId: null,
  messageLogChannelId: null,
  messageLogVerbose: false,
  voiceLogChannelId: null,
  roleLogChannelId: null,
  boostLogChannelId: null,
  noLogChannelIds: [],
  boostEmbed: false,
  boostEmbedText: '💜 Merci {user} pour le boost de {guild} !',
  embedColor: 0x8b5cf6,
  publicCommands: false,
  noderankRoleIds: [],
  picOnlyChannelIds: [],
  suggestionChannelId: null,
  tempvocHubId: null
})

/**
 * Every bot command, grouped, as structured data for the dashboard console
 * (and the mobile remote). Each entry is a usage string; the first token is the
 * command name. Kept in step with the in-Discord HELP text.
 */
export const SVM_COMMAND_GROUPS: SvmCommandGroup[] = [
  {
    title: 'Modération',
    commands: [
      'clear <n> [membre]',
      'clear all sanctions',
      'warn <membre> [raison]',
      'mute <membre> [durée] [raison]',
      'tempmute <membre> <durée> [raison]',
      'unmute <membre>',
      'kick <membre> [raison]',
      'ban <membre> [raison]',
      'tempban <membre> <durée> [raison]',
      'unban <membre>',
      'banlist',
      'unbanall',
      'timeout <membre> <durée> [raison]',
      'addrole <membre> <rôle>',
      'delrole <membre> <rôle>',
      'temprole <membre> <rôle> <durée>',
      'untemprole <membre> <rôle>',
      'derank <membre>',
      'lock [salon]',
      'unlock [salon]',
      'lockall',
      'unlockall',
      'slowmode <durée> [salon]',
      'sanctions <membre>',
      'del sanction <membre> <n>',
      'clear sanction <membre>',
      'clearallsanctions'
    ]
  },
  {
    title: 'Réglages',
    commands: [
      'settings',
      'prefix <p>',
      'mainprefix <p>',
      'say <message>',
      'timeout on/off',
      'clear limit <n>',
      'set muterole <rôle>',
      'theme <hex>'
    ]
  },
  {
    title: 'Automod',
    commands: [
      'antispam on/off',
      'antispam <n>/<sec>',
      'antilink on/off',
      'antilink invite/all',
      'antimassmention on/off',
      'antimassmention <n>',
      'antibadword on/off',
      'badword add <mot>',
      'badword del <mot>',
      'badword list',
      'clear badwords',
      'spam allow/deny/reset [salon]',
      'link allow/deny/reset [salon]'
    ]
  },
  {
    title: 'Strikes',
    commands: [
      'strike',
      'strike <spam/link/mention/badword> <n>',
      'punish',
      'add punish <strikes> <mute/kick/ban> [durée]',
      'del punish <n>',
      'punish setup'
    ]
  },
  {
    title: 'Antiraid',
    commands: [
      'secur off/on/max',
      'antitoken on/off/lock',
      'antitoken <n>/<durée>',
      'creation limit <durée>',
      'antiupdate off/on/max',
      'antichannel off/on/max',
      'antirole off/on/max',
      'antirole danger/all',
      'antiwebhook off/on/max',
      'antiunban off/on/max',
      'antibot off/on/max',
      'antiban off/on/max',
      'antiban <n>/<durée>',
      'antieveryone off/on/max',
      'antieveryone <n>/<durée>',
      'antideco off/on/max',
      'antideco <n>/<durée>',
      'blrank on/off/max',
      'blrank danger/all',
      'blrank add/del <membre>',
      'punition <protection/all> <derank/kick/ban>',
      'wl <membre>',
      'unwl <membre>',
      'clear wl',
      'clear webhooks',
      'raidlog on/off [salon]',
      'raidping <rôles>'
    ]
  },
  {
    title: 'Logs',
    commands: [
      'modlog on/off [salon]',
      'messagelog on/off [salon]',
      'messagelog verbose on/off',
      'voicelog on/off [salon]',
      'rolelog on/off [salon]',
      'boostlog on/off [salon]',
      'nolog add/del [salon]',
      'autoconfiglog',
      'boost embed on/off/test',
      'set boostembed <texte>'
    ]
  },
  {
    title: 'Outils',
    commands: [
      'serverinfo',
      'user [membre]',
      'member [membre]',
      'role <rôle>',
      'channel [salon]',
      'pic [membre]',
      'banner [membre]',
      'server pic',
      'server banner',
      'snipe',
      'emoji <émoji>',
      'boosters',
      'alladmins',
      'allbots',
      'botadmins',
      'rolemembers <rôle>',
      'vocinfo'
    ]
  },
  {
    title: 'Mod+',
    commands: [
      'cmute <membre>',
      'tempcmute <membre> <durée>',
      'uncmute <membre>',
      'mutelist',
      'unmuteall',
      'noderank add/del <rôle>',
      'massiverole <rôle> [rôle]',
      'unmassiverole <rôle> [rôle]',
      'piconly add/del [salon]',
      'public on/off',
      'public allow/deny/reset [salon]',
      'autopublish on/off',
      'autodelete moderation command on/off/<durée>',
      'perms',
      'set perm <cmd> <rôle>',
      'del perm <rôle>',
      'clear perms'
    ]
  },
  {
    title: 'Bot',
    commands: [
      'set name',
      'set pic',
      'set profil',
      'stream [texte]',
      'playto [texte]',
      'watch [texte]',
      'listen [texte]',
      'compet [texte]',
      'remove activity',
      'online',
      'idle',
      'dnd',
      'invisible',
      'server list',
      'invite <id>',
      'serverleave <id>',
      'mp <membre> <message>',
      'bl <membre> [raison]',
      'unbl <membre>',
      'blinfo <membre>',
      'bl list',
      'clear bl'
    ]
  },
  {
    title: 'Communauté',
    commands: [
      'rolemenu <rôles>',
      'suggestion settings',
      'suggestion <message>',
      'leaderboard suggestion',
      'reminder <durée> <message>',
      'reminder list',
      'tempvoc <id salon>/off',
      'custom <mot> <réponse>',
      'custom del <mot>',
      'custom transfer <id>',
      'customlist',
      'clear custom'
    ]
  },
  {
    title: 'Divers',
    commands: [
      'calc <calcul>',
      'choose <a, b, c>',
      'wiki <mot>',
      'wiki search <mot>',
      'loading <durée> <message>',
      'sync <salon/catégorie/all>',
      'renew [salon]'
    ]
  },
  {
    title: 'Giveaways',
    commands: ['giveaway <durée> [nb] <lot>', 'end giveaway <id>', 'reroll [id]']
  },
  {
    title: 'Vocal',
    commands: ['voicemove <départ> <arrivée>', 'voicekick <membre...>', 'cleanup [salon]', 'bringall <salon>']
  },
  {
    title: 'Serveur',
    commands: [
      'restrict <émoji> <rôle>',
      'unrestrict <émoji>',
      'autoreact add/del <salon> <émoji>',
      'autoreact list',
      'create <émoji> [nom]',
      'newsticker [nom]'
    ]
  },
  {
    title: 'Arrivées / Départs',
    commands: [
      'join settings',
      'join message <…/off>',
      'join channel <…/off>',
      'join dm <…/off>',
      'join role add/del <rôle>',
      'join test',
      'leave settings',
      'leave message <…/off>',
      'leave channel <…/off>',
      'leave test'
    ]
  },
  {
    title: 'Tickets',
    commands: [
      'ticket panel [salon]',
      'ticket category <catégorie/off>',
      'ticket role add/del <rôle>',
      'ticket log <salon/off>',
      'claim',
      'rename <nom>',
      'add <membre>',
      'del <membre>',
      'close [raison]'
    ]
  },
  {
    title: 'Formulaires',
    commands: [
      'formulaire list',
      'formulaire create <#salon-log> | Titre | Q1 | Q2 …',
      'formulaire panel <id> [salon]',
      'formulaire del <id>'
    ]
  },
  {
    title: 'Modmail',
    commands: ['modmail on/off', 'modmail category <catégorie>', 'openmodmail <membre>', 'close']
  },
  {
    title: 'Backups',
    commands: [
      'server backup <nom>',
      'backup list server',
      'load server backup <nom>',
      'delete server backup <nom>',
      'emoji backup <nom>',
      'backup list',
      'load emoji backup <nom>',
      'delete emoji backup <nom>'
    ]
  }
]
