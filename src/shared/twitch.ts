// Contract for the Twitch Notif module.
//
// Unlike questfarm/badges/autobump this module is NOT a selfbot: it drives real
// Discord BOT tokens + the official Twitch Helix API, so there is no ToS/ban
// risk. Bot tokens and the Twitch client-secret are stored OS-encrypted
// (safeStorage/DPAPI) in the module's own store, never in plain .env.

/** A Discord bot identity. The token lives encrypted in the module store. */
export interface TwBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
}

/** Shared Twitch application credentials (one app covers every watch). */
export interface TwTwitchApp {
  clientId: string
  hasSecret: boolean
}

export type TwMentionKind = 'none' | 'everyone' | 'here' | 'role' | 'user'

/** One monitored Twitch channel → one bot → one or more Discord channels. */
export interface TwWatch {
  id: string
  twitchLogin: string
  botId: string
  channelIds: string[]
  mentionKind: TwMentionKind
  mentionId: string
  template: string
  notifyOffline: boolean
  enabled: boolean
  // runtime (persisted so a restart never re-notifies the same live)
  live: boolean
  lastStreamId: string | null
  lastTitle: string | null
  lastGame: string | null
  lastViewers: number | null
  lastThumb: string | null
  lastStartedAt: string | null
  lastNotifiedAt: number | null
  lastError: string | null
}

export interface TwLog {
  level: string
  text: string
  watch: string | null
  at: number
}

export interface TwState {
  encryptionOk: boolean
  bots: TwBot[]
  twitch: TwTwitchApp
  watches: TwWatch[]
  running: boolean
  checkIntervalSec: number
  logs: TwLog[]
}

/** A bot's guilds + their text channels, for the channel picker. */
export interface TwGuildChannels {
  guildId: string
  guildName: string
  guildIcon: string | null
  channels: { id: string; name: string }[]
}

export const TW = {
  getState: 'tw:getState',
  addBot: 'tw:addBot',
  removeBot: 'tw:removeBot',
  setTwitchApp: 'tw:setTwitchApp',
  listChannels: 'tw:listChannels',
  saveWatch: 'tw:saveWatch',
  removeWatch: 'tw:removeWatch',
  toggleWatch: 'tw:toggleWatch',
  testWatch: 'tw:testWatch',
  checkNow: 'tw:checkNow',
  setInterval: 'tw:setInterval',
  clearLogs: 'tw:clearLogs',
  event: 'tw:event'
} as const

export interface TwApi {
  getState(): Promise<TwState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; bot?: TwBot }>
  removeBot(id: string): Promise<TwState>
  setTwitchApp(clientId: string, clientSecret: string | null): Promise<{ ok: boolean; error?: string }>
  listChannels(botId: string): Promise<TwGuildChannels[]>
  saveWatch(data: Partial<TwWatch>): Promise<TwWatch>
  removeWatch(id: string): Promise<TwState>
  toggleWatch(id: string, enabled: boolean): Promise<TwState>
  testWatch(id: string): Promise<{ ok: boolean; error?: string }>
  checkNow(): Promise<TwState>
  setPollInterval(sec: number): Promise<TwState>
  clearLogs(): Promise<TwState>
  onEvent(cb: (s: TwState) => void): () => void
}

/** Default notification template. Placeholders resolved at send time. */
export const TW_DEFAULT_TEMPLATE = '🔴 **{streamer}** est en live ! {url}'

export function renderTemplate(
  tpl: string,
  vars: { streamer: string; game: string; title: string; url: string; viewers: number | string }
): string {
  return (tpl || TW_DEFAULT_TEMPLATE)
    .replace(/\{streamer\}/g, vars.streamer)
    .replace(/\{game\}/g, vars.game)
    .replace(/\{title\}/g, vars.title)
    .replace(/\{url\}/g, vars.url)
    .replace(/\{viewers\}/g, String(vars.viewers))
}
