// Contract for the Rich Presence module — sets a custom activity (e.g. a
// "Streaming Darling" card linked to your Twitch) on ONE selfbot account and
// keeps the gateway connection alive so the activity stays visible. It auto-
// applies on app launch when enabled.
//
// IMPORTANT: this module ONLY sets the presence/activity. Unlike the Onliner it
// never edits the account's display name, avatar, bio or any profile field — so
// it is safe to point at a main account.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (against Discord
// ToS, ban risk) → needsToken:true. Treated as the user's OWN account.

export type PrActivityType = 'PLAYING' | 'STREAMING' | 'LISTENING' | 'WATCHING' | 'COMPETING'
export type PrStatus = 'online' | 'idle' | 'dnd' | 'invisible'
export type PrLink = 'offline' | 'connecting' | 'online' | 'error'

export interface PrConfig {
  /** Vault entry id of the account to run the presence on (null = none chosen). */
  accountId: string | null
  /** Auto-connect and apply the presence as soon as the app launches. */
  enabled: boolean
  type: PrActivityType
  /** Main label — shows as "Playing/Streaming <name>". Default "Darling". */
  name: string
  /** For STREAMING: a twitch.tv / youtube.com URL (needed for the purple badge
   *  and the "Watch" button). Ignored for the other types. */
  url: string
  /** Optional second line under the activity. */
  details: string
  /** Optional third line under the activity. */
  state: string
  /** Presence dot. */
  status: PrStatus
}

export interface PrLog {
  level: string
  text: string
  at: number
}

export interface PrAccountRef {
  id: string
  label: string
  username: string | null
}

export interface PrState {
  encryptionOk: boolean
  link: PrLink
  /** The connected account's tag, once online. */
  tag: string | null
  error: string | null
  config: PrConfig
  accounts: PrAccountRef[]
  logs: PrLog[]
}

export const PR = {
  getState: 'pr:getState',
  setConfig: 'pr:setConfig',
  start: 'pr:start',
  stop: 'pr:stop',
  clearLogs: 'pr:clearLogs',
  event: 'pr:event'
} as const

export interface PrApi {
  getState(): Promise<PrState>
  setConfig(patch: Partial<PrConfig>): Promise<PrState>
  start(): Promise<PrState>
  stop(): Promise<PrState>
  clearLogs(): Promise<PrState>
  onEvent(cb: (s: PrState) => void): () => void
}

export const PR_DEFAULT_CONFIG: PrConfig = {
  accountId: null,
  enabled: false,
  type: 'STREAMING',
  name: 'Darling',
  url: 'https://www.twitch.tv/kda_sythra',
  details: '',
  state: '',
  status: 'online'
}

export const PR_ACTIVITY_TYPES: { value: PrActivityType; fr: string; en: string }[] = [
  { value: 'STREAMING', fr: 'Diffuse', en: 'Streaming' },
  { value: 'PLAYING', fr: 'Joue à', en: 'Playing' },
  { value: 'LISTENING', fr: 'Écoute', en: 'Listening to' },
  { value: 'WATCHING', fr: 'Regarde', en: 'Watching' },
  { value: 'COMPETING', fr: 'En compétition dans', en: 'Competing in' }
]

/** Discord only renders the STREAMING card for others when the url is twitch/youtube. */
export const PR_STREAM_URL_RE = /^https?:\/\/(www\.)?(twitch\.tv|youtube\.com|youtu\.be)\//i
