// Contract for the Greeter module — a real Discord *bot* that greets new members.
//
// Like Twitch Notif this is NOT a selfbot: it drives a real bot token over the
// official gateway + REST, so there is no ToS/ban risk. It needs the privileged
// GUILD_MEMBERS intent (enabled in the Discord developer portal) to receive
// member joins. Bot tokens are stored OS-encrypted (safeStorage/DPAPI).

/** A Discord bot identity. The token lives encrypted in the module store. */
export interface GrBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
  link: 'live' | 'connecting' | 'offline'
  detail: string | null
}

/** A guild the bot is in + its text channels, for the picker. */
export interface GrGuildChannels {
  guildId: string
  guildName: string
  guildIcon: string | null
  memberCount: number | null
  channels: { id: string; name: string }[]
}

/** One welcome rule: a bot greets joiners of one guild in one or more channels. */
export interface GrWelcome {
  id: string
  botId: string
  guildId: string
  guildName: string
  channelIds: string[]
  // One is picked at random per join, so the greeting feels less robotic.
  messages: string[]
  pingUser: boolean
  // 0 = keep forever; otherwise delete the greeting after N seconds.
  autoDeleteSec: number
  enabled: boolean
  // runtime (persisted)
  lastJoinName: string | null
  lastSentAt: number | null
  joinCount: number
  lastError: string | null
}

export interface GrLog {
  level: string
  text: string
  guild: string | null
  at: number
}

export interface GrState {
  encryptionOk: boolean
  bots: GrBot[]
  welcomes: GrWelcome[]
  running: boolean
  logs: GrLog[]
}

export const GR = {
  getState: 'gr:getState',
  addBot: 'gr:addBot',
  removeBot: 'gr:removeBot',
  listGuilds: 'gr:listGuilds',
  saveWelcome: 'gr:saveWelcome',
  removeWelcome: 'gr:removeWelcome',
  toggleWelcome: 'gr:toggleWelcome',
  testWelcome: 'gr:testWelcome',
  start: 'gr:start',
  stop: 'gr:stop',
  clearLogs: 'gr:clearLogs',
  event: 'gr:event'
} as const

export interface GrApi {
  getState(): Promise<GrState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; bot?: GrBot }>
  removeBot(id: string): Promise<GrState>
  listGuilds(botId: string): Promise<GrGuildChannels[]>
  saveWelcome(data: Partial<GrWelcome>): Promise<GrWelcome>
  removeWelcome(id: string): Promise<GrState>
  toggleWelcome(id: string, enabled: boolean): Promise<GrState>
  testWelcome(id: string): Promise<{ ok: boolean; error?: string }>
  start(): Promise<GrState>
  stop(): Promise<GrState>
  clearLogs(): Promise<GrState>
  onEvent(cb: (s: GrState) => void): () => void
}

export const GR_DEFAULT_MESSAGES = [
  'Bienvenue {mention} sur **{server}** ! 🎉 Tu es notre membre n°{count}.',
  'Un nouveau visage ! Fais comme chez toi, {mention} 💫',
  'Hey {user}, content de te voir sur **{server}** 👋'
]

/** Resolve the {user}/{mention}/{server}/{count} placeholders. */
export function renderWelcome(
  tpl: string,
  vars: { user: string; mention: string; server: string; count: number | string }
): string {
  return (tpl || '')
    .replace(/\{user\}/g, vars.user)
    .replace(/\{mention\}/g, vars.mention)
    .replace(/\{server\}/g, vars.server)
    .replace(/\{count\}/g, String(vars.count))
}
