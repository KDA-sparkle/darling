import type { SbSettingsSnapshot, SbSettingValue } from './selfbot'

// Contract for the PC <-> phone link (v2: bot-free relay).
//
// The desktop app is the HOST: it runs the bots and owns the tokens, which NEVER
// travel over this link. The phone is a REMOTE: a dashboard + control surface.
//
// Transport = a public pub/sub relay (ntfy by default), reached over plain HTTP.
// NO Discord bot, NO webhook, NO account: pairing mints a random high-entropy
// TOPIC plus a 256-bit key, and that is the whole secret. Two derived topics
// carry the two directions (topic+'h' = host->phone, topic+'r' = phone->host).
// Everything is end to end encrypted with the pairing key, so the relay only
// ever holds ciphertext; the topic name is the only thing guarding who can see
// the (encrypted) traffic, so it must be unguessable. The relay URL is part of
// the pairing, so a user can point both sides at their own self-hosted relay.
//
// Message flow (each side holds ONE long-lived streaming subscription; delivery
// is push, so there is NO polling and NO blind heartbeat — a public relay caps
// how many messages you may PUBLISH per day, but an open subscription is free):
//   host -> phone : the host PUBLISHES a state message to topic+'h' whenever the
//                   state actually changes (debounced), and once in reply to a
//                   phone 'ping'. The phone receives it on its open stream.
//   phone -> host : the phone PUBLISHES a command to topic+'r'; the host receives
//                   it on its open stream and PUBLISHES an ack (to topic+'h').
//   liveness      : on-demand, not timed. The phone sends a 'ping' when it opens
//                   or on pull-to-refresh; a fresh state back within
//                   LINK_STALE_AFTER_MS means the PC is up, otherwise offline.
//
// Either direction MAY chunk a payload larger than one relay message
// (mid/part/parts); the receiver reassembles by `mid`.

export const LINK_PROTOCOL_VERSION = 2

export type LinkRole = 'host' | 'remote'

/** Debounce window: group a burst of state changes into one publish (NOT a heartbeat). */
export const LINK_STATE_MIN_EDIT_MS = 800
/**
 * Max bytes of a single relay message (the whole envelope JSON). ntfy.sh caps a
 * message at 4096 bytes; stay well under it, chunking larger payloads.
 */
export const LINK_MSG_MAX_BYTES = 3600
/** Plaintext bytes per chunk before encryption, sized so one chunk's envelope stays under LINK_MSG_MAX_BYTES. */
export const LINK_PART_BYTES = 2200
/** The phone treats the host as OFFLINE after this long with no new state since its last ping. */
export const LINK_STALE_AFTER_MS = 15000
// NOTE: replay defense is `seq` ONLY (strictly-increasing, persisted both
// sides). `at` is advisory for display; never reject a command on `at` alone,
// because the two devices' clocks may differ.
/** How many recent command acks the host keeps in the ack message (phone dedups by id). */
export const LINK_ACK_KEEP = 16

// ---- chunking + AAD (both sides MUST match exactly) -----------------------
// A payload too large for one message is split as PLAINTEXT (the LinkMessage
// JSON string) into N parts BEFORE encryption; EACH part is then encrypted
// SEPARATELY with its OWN fresh iv into its own envelope (same mid, part 0..N-1,
// parts=N). The receiver decrypts each envelope, then concatenates the
// plaintext parts in `part` order to rebuild the JSON. Either direction chunks.
//
// The AES-GCM additional authenticated data (AAD) is the UTF-8 bytes of exactly:
//     `${v}|${from}|${seq}|${mid ?? ''}|${part ?? ''}|${parts ?? ''}`
// so version, sender, sequence and the chunk coordinates are all authenticated
// and cannot be altered or reordered. Single (unchunked) envelopes use empty
// strings for the mid/part/parts fields in the AAD.
export const LINK_AAD = (e: Pick<LinkEnvelope, 'v' | 'from' | 'seq' | 'mid' | 'part' | 'parts'>): string =>
  `${e.v}|${e.from}|${e.seq}|${e.mid ?? ''}|${e.part ?? ''}|${e.parts ?? ''}`

/**
 * The encrypted envelope actually posted to the relay channel. `ct` is a
 * LinkMessage (JSON) encrypted with the pairing key (AES-GCM). No token and no
 * readable state ever appear in cleartext.
 *
 * ANTI-REPLAY: `v`, `from`, `seq` (and the chunk fields when present) are passed
 * as the AES-GCM AAD, so they are authenticated and cannot be altered. `seq` is
 * monotonic per sender; BOTH sides persist the last seq they accepted from the
 * other and reject anything not strictly greater (so an old "setBotEnabled"
 * cannot be replayed after a restart).
 */
export interface LinkEnvelope {
  v: number
  from: LinkRole
  /** base64 AES-GCM nonce */
  iv: string
  /** base64 ciphertext of a LinkMessage, or of one chunk of it */
  ct: string
  /** monotonic per sender; authenticated as AAD, persisted both sides */
  seq: number
  // ---- chunking, for payloads over one relay message (LINK_MSG_MAX_BYTES) ----
  /** id tying the chunks of one LinkMessage together (omitted when single) */
  mid?: string
  /** 0-based chunk index */
  part?: number
  /** total number of chunks */
  parts?: number
}

// ---- messages (plaintext, before encryption) ------------------------------
export interface LinkHello {
  t: 'hello'
  role: LinkRole
  device: string
  at: number
}
export interface LinkStateMsg {
  t: 'state'
  snapshot: LinkSnapshot
  at: number
}
export interface LinkPatchMsg {
  t: 'patch'
  changes: LinkFeaturePatch[]
  at: number
}
export interface LinkCmdMsg {
  t: 'cmd'
  id: string
  cmd: LinkCommand
  at: number
}
export interface LinkAck {
  id: string
  ok: boolean
  error?: string
  at: number
}
/**
 * The ack message carries the LAST LINK_ACK_KEEP acks, not one: the host edits
 * it in place, so a single-ack message would be overwritten before the phone
 * polled it. The phone dedups by `id`.
 */
export interface LinkAcksMsg {
  t: 'acks'
  items: LinkAck[]
  at: number
}
export interface LinkPingMsg {
  t: 'ping'
  at: number
}
export type LinkMessage = LinkHello | LinkStateMsg | LinkPatchMsg | LinkCmdMsg | LinkAcksMsg | LinkPingMsg

// ---- state the host publishes ---------------------------------------------
/** Enough for the remote to render its dashboards, with no secrets. */
export interface LinkSnapshot {
  /** The host's own assertion. The phone still treats the host as offline when the state's `at` is older than LINK_STALE_AFTER_MS (PC asleep/off). */
  hostOnline: true
  bots: LinkBot[]
  /** Script/module toggles, from the bot registry and modules. */
  features: LinkFeature[]
  /**
   * Selfbot modules, one per registered feature, with their per-account state.
   * Additive (v1.1): an older remote simply ignores it. No token or secret.
   */
  sbFeatures?: LinkSbFeature[]
  /**
   * Server Manager (Gestion): per bot, the servers it manages and the main
   * on/off switches for each. Additive (v1.2): an older remote ignores it.
   * Only booleans, no token/role/channel ids beyond the server id and name.
   */
  svm?: LinkSvmBot[]
  /**
   * Full detail of the one server the phone has focused (setSvmFocus): channel
   * and role pick lists, bad words, welcome texts. Additive (v1.4): present only
   * while focused, so the steady-state snapshot stays small on a metered relay.
   */
  svmDetail?: LinkSvmDetail
  /**
   * The shared bots' presence + name (Twitch Notif module). Additive (v1.5): an
   * older remote ignores it. twKeepOnline mirrors the module's "keep online".
   */
  twBots?: LinkTwBot[]
  twKeepOnline?: boolean
  /**
   * The settings of the one selfbot module+account the phone has focused
   * (setSbFocus). Additive (v1.6): present only while focused.
   */
  sbSettings?: LinkSbSettings
  /**
   * A short rolling log of recent state changes (newest first), so the phone's
   * home can show "what just happened". Additive (v1.8): an older remote ignores
   * it. No secret: only a name/label and the kind of change.
   */
  recent?: LinkActivity[]
  /**
   * The Message Scheduler jobs, and the accounts a message job may use.
   * Additive (v1.9): an older remote ignores it. No token: accounts carry a
   * label only, jobs carry the target id the user already typed on the PC.
   */
  sched?: LinkSchedJob[]
  schedAccounts?: LinkSchedAccount[]
  /**
   * The rare easter-egg skin the host is currently showing, so the phone can
   * wear the same portrait. Additive (v1.10): an older remote ignores it.
   * 'none' or absent means the normal look.
   */
  secretSkin?: 'none' | 's500k' | 's1b'
  /**
   * Auto-Bump tasks, grouped by account. Additive (v1.11): an older remote
   * ignores it. No token: each task carries only its already-chosen target
   * names/ids and timing. New tasks are still created on the PC (channel/command
   * browsing lives there); the phone edits interval, enables/disables, deletes.
   */
  ab?: LinkAbAccount[]
}

/** One Auto-Bump account and its tasks, for the phone (no token). */
export interface LinkAbAccount {
  accountId: string
  label: string
  link: string
  tasks: LinkAbTask[]
}

/** One Auto-Bump task as the phone sees it (scalar, no secret). */
export interface LinkAbTask {
  id: string
  name: string
  guildName: string
  channelName: string
  botName: string
  command: string
  intervalMinutes: number
  enabled: boolean
  nextAt: number | null
  lastAt: number | null
  count: number
}

/** A selfbot account the phone may pick for a scheduled message (label only). */
export interface LinkSchedAccount {
  id: string
  label: string
}

/** A scheduler job as the phone sees it (no token/secret). */
export interface LinkSchedJob {
  id: string
  type: 'message' | 'reminder'
  accountId: string
  accountLabel: string
  target: 'channel' | 'user'
  channelId: string
  content: string
  kind: 'once' | 'daily' | 'interval'
  /** once: epoch ms. */
  when: number | null
  /** daily: 'HH:MM'. */
  time: string | null
  /** interval: minutes. */
  intervalMin: number | null
  enabled: boolean
  nextRun: number | null
  lastStatus: 'ok' | 'error' | null
}

/** What the phone sends to create (no id) or edit (id set) a scheduler job. */
export interface LinkSchedDraft {
  id?: string
  type: 'message' | 'reminder'
  accountId: string
  target: 'channel' | 'user'
  channelId: string
  content: string
  kind: 'once' | 'daily' | 'interval'
  when: number | null
  time: string | null
  intervalMin: number | null
  enabled: boolean
}

/** One entry of the home activity feed: a state change the host observed. */
export interface LinkActivity {
  /** stable-ish id for the list key (source + monotonic counter) */
  id: string
  /** when it happened (host clock, ms) */
  at: number
  /** 'on' | 'off' (enable flips) | 'live' | 'error' | 'offline' (link changes) */
  event: 'on' | 'off' | 'live' | 'error' | 'offline'
  /** 'bot' | 'selfbot' | 'module', for the sub-label */
  kind: 'bot' | 'selfbot' | 'module'
  /** module name key, resolved to the phone's language with the module dictionary */
  nameKey?: string
  /** literal label (bots carry a label, not a name key) */
  label?: string
}

/** The Server Manager switches a phone may flip per server (all plain booleans
 *  on the per-guild config). `enabled` is the master gate for that server. */
export const LINK_SVM_TOGGLES = [
  'enabled',
  'antispam',
  'antilink',
  'antimassmention',
  'antibadword',
  'antitoken',
  'antitokenLock',
  'autopublish',
  'publicCommands'
] as const
export type LinkSvmToggle = (typeof LINK_SVM_TOGGLES)[number]

/** Numeric sensitivities a phone may tune per server. All plain numbers on the
 *  per-guild config; the host clamps each to the range below. */
export const LINK_SVM_NUMBERS = [
  'antispamCount',
  'antispamWindow',
  'antimassmentionCount',
  'antitokenCount',
  'antitokenWindow',
  'clearLimit'
] as const
export type LinkSvmNumber = (typeof LINK_SVM_NUMBERS)[number]

/** Allowed range + step for each tunable number (both sides agree; host clamps). */
export const LINK_SVM_NUMBER_RANGE: Record<LinkSvmNumber, { min: number; max: number; step: number }> = {
  antispamCount: { min: 2, max: 30, step: 1 },
  antispamWindow: { min: 1, max: 60, step: 1 },
  antimassmentionCount: { min: 2, max: 50, step: 1 },
  antitokenCount: { min: 2, max: 100, step: 1 },
  antitokenWindow: { min: 1, max: 120, step: 1 },
  clearLimit: { min: 1, max: 1000, step: 10 }
}
/** Max length of a command prefix the phone may set. */
export const LINK_SVM_PREFIX_MAX = 8

// ---- Server Manager detail (v1.4): channel/role pickers, bad words, texts ----
// The full pick lists of ONE server are large, so they are NOT in every
// snapshot. The phone "focuses" a (bot, guild) with setSvmFocus; only then does
// the host attach that guild's detail (LinkSvmDetail) to the snapshot, and it
// drops it again when the phone focuses null. Steady-state snapshots stay small.

/** Single-select TEXT channel fields (logs, suggestions, welcome/goodbye). null clears. */
export const LINK_SVM_CHANNELS = [
  'logChannelId',
  'modLogChannelId',
  'messageLogChannelId',
  'voiceLogChannelId',
  'roleLogChannelId',
  'boostLogChannelId',
  'raidLogChannelId',
  'suggestionChannelId',
  'joinChannelId',
  'leaveChannelId'
] as const
export type LinkSvmChannel = (typeof LINK_SVM_CHANNELS)[number]

/** Single-select VOICE channel fields (temp-voice hub). */
export const LINK_SVM_VOICE = ['tempvocHubId'] as const
export type LinkSvmVoice = (typeof LINK_SVM_VOICE)[number]

/** Multi-select TEXT channel list fields (add/remove one at a time). */
export const LINK_SVM_CHANNEL_LISTS = ['picOnlyChannelIds', 'noLogChannelIds'] as const
export type LinkSvmChannelList = (typeof LINK_SVM_CHANNEL_LISTS)[number]

/** Single-select role fields. */
export const LINK_SVM_ROLES = ['muteRoleId'] as const
export type LinkSvmRole = (typeof LINK_SVM_ROLES)[number]

/** Multi-select role list fields (add/remove one at a time). */
export const LINK_SVM_ROLE_LISTS = ['modRoleIds', 'noderankRoleIds', 'raidPingRoleIds'] as const
export type LinkSvmRoleList = (typeof LINK_SVM_ROLE_LISTS)[number]

/** Free-text fields (welcome / goodbye message). Empty clears. */
export const LINK_SVM_TEXTS = ['joinMessage', 'leaveMessage'] as const
export type LinkSvmText = (typeof LINK_SVM_TEXTS)[number]
export const LINK_SVM_TEXT_MAX = 500
export const LINK_SVM_BADWORD_MAX = 60
export const LINK_SVM_BADWORDS_MAX = 200

/** A channel or role the phone can pick. */
export interface LinkSvmOption {
  id: string
  name: string
}

// ---- Bot presence (v1.5): status / activity / username of the shared bots ----
// The bots' presence + name live in the Twitch Notif module (it keeps them
// online and applies their presence). The phone reads and sets them here. The
// presence shows on Discord only while "keep online" is on (twKeepOnline).
export const LINK_TW_STATUS = ['online', 'idle', 'dnd', 'invisible'] as const
export type LinkTwStatus = (typeof LINK_TW_STATUS)[number]
export const LINK_TW_ACTIVITY = ['PLAYING', 'STREAMING', 'LISTENING', 'WATCHING', 'COMPETING'] as const
export type LinkTwActivity = (typeof LINK_TW_ACTIVITY)[number]

/** A shared bot's presence + name as the phone sees it (no token). */
export interface LinkTwBot {
  id: string
  label: string
  botName: string | null
  /** Live: the bot currently holds a gateway connection. */
  online: boolean
  status: LinkTwStatus
  activityType: LinkTwActivity
  activityText: string
  activityUrl: string
}

/**
 * The full editable detail of the one focused server: pick lists + current
 * picks. Present in the snapshot only while the phone has focused this
 * (bot, guild); undefined otherwise.
 */
export interface LinkSvmDetail {
  botId: string
  guildId: string
  channels: LinkSvmOption[]
  voiceChannels: LinkSvmOption[]
  roles: LinkSvmOption[]
  channelSel: Record<LinkSvmChannel, string | null>
  voiceSel: Record<LinkSvmVoice, string | null>
  channelLists: Record<LinkSvmChannelList, string[]>
  roleSel: Record<LinkSvmRole, string | null>
  roleLists: Record<LinkSvmRoleList, string[]>
  texts: Record<LinkSvmText, string>
  badwords: string[]
}

/** One bot in the Server Manager, with the servers it currently manages. */
export interface LinkSvmBot {
  botId: string
  label: string
  guilds: LinkSvmGuild[]
}
/** One managed server and its main switches, as the phone sees it. */
export interface LinkSvmGuild {
  guildId: string
  name: string
  /** Convenience mirror of toggles.enabled (the server's master gate). */
  enabled: boolean
  toggles: Record<LinkSvmToggle, boolean>
  /**
   * Sensitivities, antilink scope and command prefix. Additive (v1.3): an older
   * remote ignores them, an older host omits them, so they are optional.
   */
  numbers?: Record<LinkSvmNumber, number>
  antilinkMode?: 'invite' | 'all'
  prefix?: string
}
/** A selfbot module as the remote sees it: on/off per account, live status, no secret. */
export interface LinkSbFeature {
  id: string
  nameKey: string
  enabled: boolean
  /** 'offline' | 'connecting' | 'live' | 'error' */
  link: string
  /** One entry per account the module runs on. `tag` is the account's label. */
  accounts: LinkSbAccount[]
  /** Additive (v1.6): the module declares remote-editable settings (per account). */
  hasSettings?: boolean
}

/** The focused selfbot module's settings for one account (rides in the snapshot
 *  only while focused, like svmDetail, to keep steady-state snapshots small). */
export interface LinkSbSettings extends SbSettingsSnapshot {
  id: string
  accountId: string
}
export interface LinkSbAccount {
  accountId: string
  enabled: boolean
  /** 'offline' | 'connecting' | 'live' | 'error' */
  link: string
  tag: string | null
}
export interface LinkBot {
  id: string
  label: string
  /** 'offline' | 'connecting' | 'live' | 'error' */
  link: string
  guildCount: number
  enabled: boolean
}
export interface LinkFeature {
  id: string
  nameKey: string
  enabled: boolean
  link: string
}
export interface LinkFeaturePatch {
  id: string
  enabled?: boolean
  link?: string
}

// ---- commands the remote may send (never carry a token) -------------------
export type LinkCommand =
  | { kind: 'setFeature'; id: string; on: boolean }
  | { kind: 'setBotEnabled'; botId: string; on: boolean }
  | { kind: 'startSubsystem'; id: string; on: boolean }
  // Additive (v1.1): toggle a selfbot module, optionally for one account.
  // Omit accountId (or null) to toggle the module as a whole.
  | { kind: 'setSbFeature'; id: string; accountId?: string | null; on: boolean }
  // Additive (v1.2): flip one Server Manager switch for one managed server.
  | { kind: 'setSvmToggle'; botId: string; guildId: string; key: LinkSvmToggle; on: boolean }
  // Additive (v1.3): tune a sensitivity, the antilink scope, or the prefix.
  | { kind: 'setSvmNumber'; botId: string; guildId: string; key: LinkSvmNumber; value: number }
  | { kind: 'setSvmMode'; botId: string; guildId: string; value: 'invite' | 'all' }
  | { kind: 'setSvmPrefix'; botId: string; guildId: string; value: string }
  // Additive (v1.4): focus one server to load its pick lists, then edit its
  // channels, roles, bad words and welcome texts. focus null clears the detail.
  | { kind: 'setSvmFocus'; botId: string | null; guildId: string | null }
  | { kind: 'setSvmChannel'; botId: string; guildId: string; key: LinkSvmChannel | LinkSvmVoice; value: string | null }
  | { kind: 'setSvmChannelList'; botId: string; guildId: string; key: LinkSvmChannelList; channelId: string; on: boolean }
  | { kind: 'setSvmRole'; botId: string; guildId: string; key: LinkSvmRole; value: string | null }
  | { kind: 'setSvmRoleList'; botId: string; guildId: string; key: LinkSvmRoleList; roleId: string; on: boolean }
  | { kind: 'setSvmBadwords'; botId: string; guildId: string; words: string[] }
  | { kind: 'setSvmText'; botId: string; guildId: string; key: LinkSvmText; value: string }
  // Additive: run any Server Manager command from the phone, in a channel.
  | { kind: 'svmRunCommand'; botId: string; guildId: string; channelId: string; text: string }
  // Additive (v1.5): set a shared bot's presence / username, or the keep-online switch.
  | {
      kind: 'setTwPresence'
      botId: string
      status: LinkTwStatus
      activityType: LinkTwActivity
      activityText: string
      activityUrl: string
    }
  | { kind: 'setTwUsername'; botId: string; name: string }
  | { kind: 'setTwKeepOnline'; on: boolean }
  // Additive (v1.6): focus one selfbot module+account to load its settings into
  // the snapshot, and edit one scalar setting.
  | { kind: 'setSbFocus'; id: string | null; accountId: string | null }
  | { kind: 'setSbSetting'; id: string; accountId: string; key: string; value: SbSettingValue }
  // Additive (v1.7): add/remove ONE item of a 'list' setting. The host applies it
  // to the current server-side list (read-modify-write), so a concurrent PC edit
  // of the same list is never clobbered the way sending the whole array would.
  | { kind: 'setSbListItem'; id: string; accountId: string; key: string; op: 'add' | 'remove'; item: string }
  // Additive (v1.9): drive the Message Scheduler. schSave creates (no id) or
  // edits (id set) a job; the others act on one job by id.
  | { kind: 'schSave'; job: LinkSchedDraft }
  | { kind: 'schToggle'; id: string; on: boolean }
  | { kind: 'schRemove'; id: string }
  | { kind: 'schRunNow'; id: string }
  // Additive (v1.11): drive Auto-Bump tasks by account + task id. No create
  // (channel/command browsing stays on the PC): the phone tunes the interval,
  // enables/disables, bumps now, or deletes an existing task.
  | { kind: 'abInterval'; accountId: string; taskId: string; minutes: number }
  | { kind: 'abToggle'; accountId: string; taskId: string; on: boolean }
  | { kind: 'abRunNow'; accountId: string; taskId: string }
  | { kind: 'abRemove'; accountId: string; taskId: string }

// ---- pairing ---------------------------------------------------------------
/**
 * Default relay when the user does not bring their own. Our own Cloudflare relay
 * (one Durable Object room per topic, ntfy-compatible wire format), which is far
 * steadier than the public ntfy instance we used before. Still carries only
 * end-to-end-encrypted envelopes; re-pair the phone to move onto it.
 */
export const LINK_DEFAULT_RELAY = 'https://darling-registry.dark-cloud-e3fd.workers.dev/r'
/** Topic charset the relay accepts, and the length of the random root we mint (base64url of 32 bytes). */
export const LINK_TOPIC_RE = /^[A-Za-z0-9_-]{16,48}$/

/**
 * What the QR carries. The host mints a random topic + key and encodes this
 * object. The typed fallback is NOT a short code: it is base64(JSON(LinkPairing))
 * copied and pasted whole, because a short code cannot carry the 256-bit key
 * without becoming guessable offline. No bot, no webhook, no account: the topic
 * IS the address and the key is the only thing that decrypts the traffic.
 */
export interface LinkPairing {
  v: number
  /** relay base URL, no trailing slash, e.g. https://ntfy.sh */
  relay: string
  /** random topic root; host->phone uses `${topic}h`, phone->host uses `${topic}r` */
  topic: string
  /** base64 256-bit AES-GCM key (end to end) */
  key: string
}

/** The two per-direction topics derived from the pairing root. */
export const linkTopics = (p: Pick<LinkPairing, 'topic'>): { toPhone: string; toHost: string } => ({
  toPhone: `${p.topic}h`,
  toHost: `${p.topic}r`
})

/** What the desktop renderer shows for the link module (no secrets). */
export interface LinkUiState {
  /** the module's own on/off */
  enabled: boolean
  /** a pairing exists (topic + key stored) */
  paired: boolean
  /** safeStorage usable (else pairing is refused) */
  encryptionAvailable: boolean
  /** relay base URL in use (not a secret) */
  relay: string | null
  /** live transport status: 'offline' | 'connecting' | 'live' | 'error' */
  link: string
}

/** IPC channels for the desktop `link` module (renderer <-> main). */
export const LINK = {
  event: 'link:event',
  getState: 'link:getState',
  beginPair: 'link:beginPair',
  confirmPair: 'link:confirmPair',
  unpair: 'link:unpair',
  setEnabled: 'link:setEnabled'
} as const

/** The bridge the renderer uses (window.link). No secret ever crosses it except the one-shot pairing payload. */
export interface LinkApi {
  getState(): Promise<LinkUiState>
  setEnabled(on: boolean): Promise<LinkUiState>
  /** Mint a fresh pairing (optionally on a custom relay URL); returns the base64 payload for the QR / pasted code. */
  beginPair(relay?: string): Promise<{ payload: string }>
  unpair(): Promise<LinkUiState>
  onEvent(cb: (s: LinkUiState) => void): () => void
}
