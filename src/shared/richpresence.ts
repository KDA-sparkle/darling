// Contract for the Rich Presence module, sets a custom activity (e.g. a
// "Streaming Darling" card linked to your Twitch) on ONE selfbot account and
// keeps the gateway connection alive so the activity stays visible. It auto-
// applies on app launch when enabled.
//
// IMPORTANT: this module ONLY sets the presence/activity. Unlike the Onliner it
// never edits the account's display name, avatar, bio or any profile field, so
// it is safe to point at a main account.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (against Discord
// ToS, ban risk) → needsToken:true. Treated as the user's OWN account.

export type PrActivityType = 'PLAYING' | 'STREAMING' | 'LISTENING' | 'WATCHING' | 'COMPETING'
export type PrStatus = 'online' | 'idle' | 'dnd' | 'invisible'
export type PrLink = 'offline' | 'connecting' | 'online' | 'error'

/** How the activity's elapsed timer is computed (like CustomRP's timestamp menu).
 *  - off: no timer.
 *  - connection: counts up from the moment this account connected.
 *  - presence: counts up from the last time the presence was applied.
 *  - app: counts up from when the app was launched.
 *  - localtime: the card reads as your local clock (start = today's midnight).
 *  - custom: the manual start/end dates below (timerStart / timerEnd). */
export type PrTimerMode = 'off' | 'connection' | 'presence' | 'app' | 'localtime' | 'custom'

export interface PrConfig {
  /** Vault entry id of the account to run the presence on (null = none chosen). */
  accountId: string | null
  /** Auto-connect and apply the presence as soon as the app launches. */
  enabled: boolean
  type: PrActivityType
  /** Main label, shows as "Playing/Streaming <name>". Default "Darling". */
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

  // --- Rich Presence (a real app-style card, like the "Playing Valorant" one).
  // These only render when applicationId is a valid Discord application id.

  /** Discord application id. Needed for images, buttons, the timer and the party
   *  counter. Create one (free) at discord.com/developers/applications. */
  applicationId: string
  /** Large image: a direct image URL (jpg/png/gif), a Discord asset id, or a
   *  twitch:/youtube:/spotify: key. External URLs are proxied via the app id. */
  largeImage: string
  /** Hover text on the large image. */
  largeText: string
  /** Small overlay image, same accepted formats as largeImage. */
  smallImage: string
  /** Hover text on the small image. */
  smallText: string
  /** How the elapsed timer is computed. Defaults to 'off'; legacy configs with a
   *  timerStart/timerEnd and no mode are treated as 'custom'. */
  timerMode: PrTimerMode
  /** Timer start (epoch ms) or null. Only used by timerMode 'custom'. */
  timerStart: number | null
  /** Timer end (epoch ms) or null. Only used by timerMode 'custom' (countdown). */
  timerEnd: number | null
  /** Party counter "current of max". Both > 0 to show it, 0 to hide. */
  partyCurrent: number
  partyMax: number
  /** Up to two buttons (text + url). Empty text hides the button. */
  button1Text: string
  button1Url: string
  button2Text: string
  button2Url: string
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
  status: 'online',
  applicationId: '',
  largeImage: '',
  largeText: '',
  smallImage: '',
  smallText: '',
  timerMode: 'off',
  timerStart: null,
  timerEnd: null,
  partyCurrent: 0,
  partyMax: 0,
  button1Text: '',
  button1Url: '',
  button2Text: '',
  button2Url: ''
}

/** A Discord application id is a 17 to 19 digit snowflake. */
export const PR_APP_ID_RE = /^[0-9]{17,19}$/

/** Rich features (images, buttons, timer, party) need a valid application id. */
export function prHasRich(c: PrConfig): boolean {
  return PR_APP_ID_RE.test(c.applicationId)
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

/** Timestamp modes for the activity timer, in menu order (like CustomRP). */
export const PR_TIMER_MODES: { value: PrTimerMode; fr: string; en: string }[] = [
  { value: 'off', fr: 'Aucun', en: 'None' },
  { value: 'connection', fr: 'Depuis la connexion', en: 'Since connection' },
  { value: 'presence', fr: 'Depuis la mise à jour', en: 'Since presence update' },
  { value: 'app', fr: "Depuis le lancement de l'app", en: 'Since the app launched' },
  { value: 'localtime', fr: 'Votre heure locale', en: 'Your local time' },
  { value: 'custom', fr: 'Horodatage personnalisé', en: 'Custom timestamp' }
]

/** The mode in effect for a config, resolving legacy configs (a manual
 *  start/end with no mode) to 'custom'. */
export function prTimerMode(c: PrConfig): PrTimerMode {
  if (c.timerMode) return c.timerMode
  return c.timerStart || c.timerEnd ? 'custom' : 'off'
}
