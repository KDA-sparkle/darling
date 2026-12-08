// Contract for the Apollo module — a real Discord *bot* that greets new members.
//
// Like Twitch Notif this is NOT a selfbot: it drives a real bot token over the
// official gateway + REST, so there is no ToS/ban risk. It needs the privileged
// GUILD_MEMBERS intent (enabled in the Discord developer portal) to receive
// member joins. Bot tokens are stored OS-encrypted (safeStorage/DPAPI).

/** A Discord bot identity. The token lives encrypted in the module store. */
export interface ApBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
  link: 'live' | 'connecting' | 'offline'
  detail: string | null
}

/** A guild the bot is in + its text channels, for the picker. */
export interface ApGuildChannels {
  guildId: string
  guildName: string
  guildIcon: string | null
  memberCount: number | null
  channels: { id: string; name: string }[]
}

/** One welcome rule: a bot greets joiners of one guild in one or more channels. */
export interface ApWelcome {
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

export interface ApLog {
  level: string
  text: string
  guild: string | null
  at: number
}

export interface ApState {
  encryptionOk: boolean
  bots: ApBot[]
  welcomes: ApWelcome[]
  running: boolean
  logs: ApLog[]
}

export const AP = {
  getState: 'ap:getState',
  addBot: 'ap:addBot',
  removeBot: 'ap:removeBot',
  listGuilds: 'ap:listGuilds',
  saveWelcome: 'ap:saveWelcome',
  removeWelcome: 'ap:removeWelcome',
  toggleWelcome: 'ap:toggleWelcome',
  testWelcome: 'ap:testWelcome',
  start: 'ap:start',
  stop: 'ap:stop',
  clearLogs: 'ap:clearLogs',
  event: 'ap:event'
} as const

export interface ApApi {
  getState(): Promise<ApState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; bot?: ApBot }>
  removeBot(id: string): Promise<ApState>
  listGuilds(botId: string): Promise<ApGuildChannels[]>
  saveWelcome(data: Partial<ApWelcome>): Promise<ApWelcome>
  removeWelcome(id: string): Promise<ApState>
  toggleWelcome(id: string, enabled: boolean): Promise<ApState>
  testWelcome(id: string): Promise<{ ok: boolean; error?: string }>
  start(): Promise<ApState>
  stop(): Promise<ApState>
  clearLogs(): Promise<ApState>
  onEvent(cb: (s: ApState) => void): () => void
}

export const AP_DEFAULT_MESSAGES = [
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
