// Contract for Server Studio, design a guild's structure (channels, roles,
// permissions) and apply it with EITHER a real bot token OR your own user token
// (selfbot). The two modes hit the exact same Discord REST endpoints; only the
// Authorization header differs (`Bot <token>` vs the raw user token). Selfbot
// use is against Discord's ToS, so the UI shows a warning in that mode.

export type SkAuthMode = 'bot' | 'selfbot'

export interface SkIdentity {
  id: string
  name: string
  avatar: string | null
  bot: boolean
}

export interface SkGuild {
  id: string
  name: string
  icon: string | null
  owner: boolean
  canManage: boolean
}

export interface SkRole {
  id: string
  name: string
  color: number
  position: number
  permissions: string
  hoist: boolean
  mentionable: boolean
  managed: boolean
}

/** Discord channel types we surface. */
export const SK_CH = { category: 4, text: 0, voice: 2, news: 5, stage: 13, forum: 15 } as const

/** A per-channel permission overwrite (role or member), as Discord returns it. */
export interface SkChannelOverwrite {
  targetId: string
  type: number // 0 role, 1 member
  allow: string
  deny: string
}
export interface SkChannel {
  id: string
  type: number
  name: string
  parentId: string | null
  position: number
  topic: string | null
  overwrites: SkChannelOverwrite[]
}

export interface SkStructure {
  roles: SkRole[]
  channels: SkChannel[]
}

// --------------------------------------------------- portable blueprint (JSON)
// Ids are intentionally dropped; apply matches by name so a blueprint is
// server-agnostic.
export interface SkBlueprintRole {
  /** Source id, added on export. Used to target the exact role when re-applied on the same server. */
  id?: string
  name: string
  color: number
  hoist: boolean
  mentionable: boolean
  permissions: string
}
/** Portable permission overwrite: targets a role by NAME ("@everyone" allowed); roleId wins when it still exists. */
export interface SkBlueprintOverwrite {
  role: string
  roleId?: string
  allow: string
  deny: string
}
export interface SkBlueprintChannel {
  /** Source id, added on export. Used to target the exact existing channel when re-applied. */
  id?: string
  type: number
  name: string
  parent: string | null // parent category NAME, or null
  topic?: string
  /** Per-channel permission overwrites, by role name. Member overwrites are dropped (not portable). */
  overwrites?: SkBlueprintOverwrite[]
}
export interface SkBlueprint {
  version: 1
  name: string
  roles: SkBlueprintRole[]
  channels: SkBlueprintChannel[]
}

export interface SkNewRole {
  name: string
  color: number
  hoist: boolean
  mentionable: boolean
  permissions: string
}
export interface SkNewChannel {
  type: number
  name: string
  parentId: string | null
  topic?: string
}
/** Partial edit of an existing role (only the given fields change). */
export interface SkRolePatch {
  name?: string
  color?: number
  hoist?: boolean
  mentionable?: boolean
  permissions?: string
}
/** Partial edit of an existing channel. */
export interface SkChannelPatch {
  name?: string
  topic?: string
}
export interface SkOverwrite {
  channelId: string
  targetId: string
  allow: string
  deny: string
}

export interface SkApplyResult {
  ok: boolean
  created: { roles: number; categories: number; channels: number; overwrites: number }
  errors: string[]
}

export interface SkWebhook {
  id: string
  name: string
  channelId: string
  avatar: string | null
  url: string | null
}

export interface SkEmoji {
  id: string
  name: string
  animated: boolean
  url: string
}

/** Emoji slots of the selected server: Discord counts static and animated separately. */
export interface SkEmojiSlots {
  /** Boost tier, 0 to 3. */
  tier: number
  /** Max static emojis, same value for animated ones. */
  limit: number
  boosts: number
}

/** Server-wide security settings read for the audit (raw Discord levels). */
export interface SkGuildSecurity {
  /** 0 none, 1 low (verified email), 2 medium (5 min account), 3 high (10 min member), 4 very high (phone). */
  verificationLevel: number
  /** 1 when moderators must have 2FA enabled. */
  mfaLevel: number
  /** 0 disabled, 1 members without roles, 2 all members. */
  explicitContentFilter: number
  /** 0 all messages, 1 mentions only. */
  defaultNotifications: number
  memberCount: number
  /** True when the server is a Community server. */
  community: boolean
}

/** Result of downloading every emoji of the server to disk. */
export interface SkEmojiExport {
  ok: boolean
  count: number
  dir?: string
  error?: string
}

export interface SkMember {
  id: string
  username: string
  nick: string | null
  avatar: string | null
  roles: string[]
  joinedAt: string | null
  bot: boolean
  /** ISO end of the member's timeout, when one is running. */
  timeoutUntil?: string | null
}

/** A banned user of the selected server. */
export interface SkBan {
  id: string
  username: string
  avatar: string | null
  reason: string | null
}

/** One change inside an audit log entry, values already turned into short text. */
export interface SkAuditChange {
  key: string
  old: string | null
  new: string | null
}

/** One entry of the server's Discord audit log. */
export interface SkAuditEntry {
  id: string
  /** Discord audit log action type (raw number, labelled in the UI). */
  actionType: number
  actorId: string | null
  actorName: string | null
  targetId: string | null
  /** Name of the target when Discord sent it (users, webhooks, integrations). */
  targetName: string | null
  reason: string | null
  /** Unix ms, from the entry id. */
  createdAt: number
  changes: SkAuditChange[]
}

export interface SkEvent {
  id: string
  name: string
  description: string | null
  startTime: string
  endTime: string | null
  status: number // 1 scheduled, 2 active, 3 completed, 4 canceled
  entityType: number // 2 voice, 3 external
  location: string | null
  channelId: string | null
  userCount: number
}
export interface SkNewEvent {
  name: string
  description?: string
  startTime: string // ISO
  endTime?: string // ISO, required for external
  entityType: number // 2 voice, 3 external
  channelId?: string // voice
  location?: string // external
}

export interface SkWelcomeChannel {
  channelId: string
  description: string
  emojiName: string | null
  emojiId: string | null
}
export interface SkWelcome {
  enabled: boolean
  description: string | null
  channels: SkWelcomeChannel[]
}

export interface SkOnboardingOption {
  id: string
  title: string
  description: string | null
  channelIds: string[]
  roleIds: string[]
}
export interface SkOnboardingPrompt {
  id: string
  title: string
  type: number // 0 multiple choice, 1 dropdown
  singleSelect: boolean
  required: boolean
  inOnboarding: boolean
  options: SkOnboardingOption[]
}
export interface SkOnboarding {
  enabled: boolean
  mode: number // 0 default, 1 advanced
  defaultChannelIds: string[]
  prompts: SkOnboardingPrompt[]
}

/** A saved, OS-encrypted token the user can reconnect with in one click. */
export interface SkSavedToken {
  id: string
  label: string
  mode: SkAuthMode
  /** Identity name captured when saved, for display. Never the token itself. */
  name: string | null
  /** Its token cannot be decrypted on this PC. */
  unreadable?: boolean
}

export interface SkState {
  mode: SkAuthMode
  connected: boolean
  identity: SkIdentity | null
  guilds: SkGuild[]
  guildId: string | null
  structure: SkStructure | null
  busy: boolean
  log: string[]
  /** Saved tokens (bot or selfbot), tokens kept encrypted on disk only. */
  saved: SkSavedToken[]
}

export const SK = {
  getState: 'sk:getState',
  connect: 'sk:connect',
  connectSaved: 'sk:connectSaved',
  saveToken: 'sk:saveToken',
  removeToken: 'sk:removeToken',
  disconnect: 'sk:disconnect',
  selectGuild: 'sk:selectGuild',
  refresh: 'sk:refresh',
  createRole: 'sk:createRole',
  editRole: 'sk:editRole',
  editChannel: 'sk:editChannel',
  setMemberNick: 'sk:setMemberNick',
  addMemberRole: 'sk:addMemberRole',
  removeMemberRole: 'sk:removeMemberRole',
  deleteRole: 'sk:deleteRole',
  createChannel: 'sk:createChannel',
  deleteChannel: 'sk:deleteChannel',
  setOverwrite: 'sk:setOverwrite',
  exportBlueprint: 'sk:exportBlueprint',
  applyBlueprint: 'sk:applyBlueprint',
  listWebhooks: 'sk:listWebhooks',
  createWebhook: 'sk:createWebhook',
  deleteWebhook: 'sk:deleteWebhook',
  sendWebhook: 'sk:sendWebhook',
  listEmojis: 'sk:listEmojis',
  createEmoji: 'sk:createEmoji',
  deleteEmoji: 'sk:deleteEmoji',
  renameEmoji: 'sk:renameEmoji',
  emojiSlots: 'sk:emojiSlots',
  exportEmojis: 'sk:exportEmojis',
  listGuildEmojis: 'sk:listGuildEmojis',
  copyEmoji: 'sk:copyEmoji',
  guildSecurity: 'sk:guildSecurity',
  saveAuditReport: 'sk:saveAuditReport',
  listBans: 'sk:listBans',
  unbanMember: 'sk:unbanMember',
  listAuditLog: 'sk:listAuditLog',
  listMembers: 'sk:listMembers',
  kickMember: 'sk:kickMember',
  banMember: 'sk:banMember',
  timeoutMember: 'sk:timeoutMember',
  listEvents: 'sk:listEvents',
  createEvent: 'sk:createEvent',
  deleteEvent: 'sk:deleteEvent',
  getWelcome: 'sk:getWelcome',
  setWelcome: 'sk:setWelcome',
  getOnboarding: 'sk:getOnboarding',
  setOnboarding: 'sk:setOnboarding',
  event: 'sk:event'
} as const

export interface SkApi {
  getState(): Promise<SkState>
  connect(mode: SkAuthMode, token: string): Promise<{ ok: boolean; error?: string }>
  /** Connect using a previously saved token, by its id. */
  connectSaved(id: string): Promise<{ ok: boolean; error?: string }>
  /** Save a token (OS-encrypted) under a label for later reuse. */
  saveToken(label: string, mode: SkAuthMode, token: string): Promise<SkState>
  /** Forget a saved token by its id. */
  removeToken(id: string): Promise<SkState>
  disconnect(): Promise<SkState>
  selectGuild(guildId: string): Promise<{ ok: boolean; error?: string }>
  refresh(): Promise<{ ok: boolean; error?: string }>
  createRole(role: SkNewRole): Promise<{ ok: boolean; error?: string }>
  /** Edit an existing role (rename, recolor, hoist, mentionable, permissions). */
  editRole(roleId: string, patch: SkRolePatch): Promise<{ ok: boolean; error?: string }>
  /** Rename a channel and/or change its topic. */
  editChannel(channelId: string, patch: SkChannelPatch): Promise<{ ok: boolean; error?: string }>
  /** Set a member's server nickname ('' clears it). */
  setMemberNick(userId: string, nick: string): Promise<{ ok: boolean; error?: string }>
  /** Give a role to a member. */
  addMemberRole(userId: string, roleId: string): Promise<{ ok: boolean; error?: string }>
  /** Remove a role from a member. */
  removeMemberRole(userId: string, roleId: string): Promise<{ ok: boolean; error?: string }>
  deleteRole(roleId: string): Promise<{ ok: boolean; error?: string }>
  createChannel(channel: SkNewChannel): Promise<{ ok: boolean; error?: string }>
  deleteChannel(channelId: string): Promise<{ ok: boolean; error?: string }>
  setOverwrite(ow: SkOverwrite): Promise<{ ok: boolean; error?: string }>
  exportBlueprint(): Promise<SkBlueprint | null>
  applyBlueprint(blueprint: SkBlueprint): Promise<SkApplyResult>
  listWebhooks(): Promise<SkWebhook[]>
  createWebhook(channelId: string, name: string): Promise<{ ok: boolean; error?: string }>
  deleteWebhook(webhookId: string): Promise<{ ok: boolean; error?: string }>
  sendWebhook(url: string, content: string, username?: string): Promise<{ ok: boolean; error?: string }>
  listEmojis(): Promise<SkEmoji[]>
  createEmoji(name: string, imageDataUri: string): Promise<{ ok: boolean; error?: string }>
  deleteEmoji(emojiId: string): Promise<{ ok: boolean; error?: string }>
  /** Rename a custom emoji of the selected server. */
  renameEmoji(emojiId: string, name: string): Promise<{ ok: boolean; error?: string }>
  /** Boost tier and emoji slot limit of the selected server. */
  emojiSlots(): Promise<SkEmojiSlots | null>
  /** Download every emoji of the selected server to Downloads/Darling Dumps/emojis and open the folder. */
  exportEmojis(): Promise<SkEmojiExport>
  /** Emojis of another server the connected account is in (source for copying). */
  listGuildEmojis(guildId: string): Promise<SkEmoji[]>
  /** Copy an emoji (Discord CDN image) into the selected server under the given name. */
  copyEmoji(sourceEmojiId: string, animated: boolean, name: string): Promise<{ ok: boolean; error?: string }>
  /** Security settings of the selected server, for the audit tab. */
  guildSecurity(): Promise<SkGuildSecurity | null>
  /** Save an audit report (Markdown) to Downloads/Darling Dumps/audit and open the folder. */
  saveAuditReport(markdown: string): Promise<{ ok: boolean; path?: string; error?: string }>
  /** Banned users of the selected server (up to 1000). */
  listBans(): Promise<{ ok: boolean; bans: SkBan[]; error?: string }>
  /** Lift a ban. */
  unbanMember(userId: string, reason?: string): Promise<{ ok: boolean; error?: string }>
  /** 50 audit log entries, newest first; `before` = last entry id for the next page, `actionType` 0 = all. */
  listAuditLog(actionType: number, before?: string): Promise<{ ok: boolean; entries: SkAuditEntry[]; error?: string }>
  listMembers(query: string): Promise<SkMember[]>
  kickMember(userId: string, reason?: string): Promise<{ ok: boolean; error?: string }>
  banMember(userId: string, deleteDays: number, reason?: string): Promise<{ ok: boolean; error?: string }>
  timeoutMember(userId: string, minutes: number, reason?: string): Promise<{ ok: boolean; error?: string }>
  listEvents(): Promise<SkEvent[]>
  createEvent(ev: SkNewEvent): Promise<{ ok: boolean; error?: string }>
  deleteEvent(eventId: string): Promise<{ ok: boolean; error?: string }>
  getWelcome(): Promise<SkWelcome | null>
  setWelcome(w: SkWelcome): Promise<{ ok: boolean; error?: string }>
  getOnboarding(): Promise<SkOnboarding | null>
  setOnboarding(o: Pick<SkOnboarding, 'enabled' | 'mode' | 'defaultChannelIds'>): Promise<{ ok: boolean; error?: string }>
  onEvent(cb: (s: SkState) => void): () => void
}

// --------------------------------------------------------- permission helpers
// Discord permissions are a 64-bit bitfield → handled as BigInt, stored/sent as
// decimal strings.
export interface SkPermDef {
  key: string
  bit: bigint
  label: string
  channel: boolean // meaningful as a per-channel overwrite
}
export const SK_PERMS: SkPermDef[] = [
  { key: 'ADMINISTRATOR', bit: 1n << 3n, label: 'Administrateur', channel: false },
  { key: 'VIEW_CHANNEL', bit: 1n << 10n, label: 'Voir le salon', channel: true },
  { key: 'SEND_MESSAGES', bit: 1n << 11n, label: 'Envoyer des messages', channel: true },
  { key: 'MANAGE_MESSAGES', bit: 1n << 13n, label: 'Gérer les messages', channel: true },
  { key: 'MANAGE_CHANNELS', bit: 1n << 4n, label: 'Gérer les salons', channel: false },
  { key: 'MANAGE_ROLES', bit: 1n << 28n, label: 'Gérer les rôles', channel: false },
  { key: 'MANAGE_GUILD', bit: 1n << 5n, label: 'Gérer le serveur', channel: false },
  { key: 'KICK_MEMBERS', bit: 1n << 1n, label: 'Expulser des membres', channel: false },
  { key: 'BAN_MEMBERS', bit: 1n << 2n, label: 'Bannir des membres', channel: false },
  { key: 'MENTION_EVERYONE', bit: 1n << 17n, label: 'Mentionner @everyone', channel: true },
  { key: 'CONNECT', bit: 1n << 20n, label: 'Se connecter (vocal)', channel: true },
  { key: 'SPEAK', bit: 1n << 21n, label: 'Parler (vocal)', channel: true }
]

export function permHas(bitfield: string, bit: bigint): boolean {
  try {
    return (BigInt(bitfield || '0') & bit) === bit
  } catch {
    return false
  }
}
export function permToggle(bitfield: string, bit: bigint, on: boolean): string {
  let v: bigint
  try {
    v = BigInt(bitfield || '0')
  } catch {
    v = 0n
  }
  v = on ? v | bit : v & ~bit
  return v.toString()
}

export const SK_COLORS = [
  0x5865f2, 0xeb459e, 0xed4245, 0xfaa61a, 0x57f287, 0x3498db, 0x9b59b6, 0xe67e22, 0x1abc9c, 0x95a5a6
]
