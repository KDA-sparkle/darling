// Contract for the PC <-> phone link (Stage 0 spec, FROZEN v1).
//
// The desktop app is the HOST: it runs the bots and owns the tokens, which NEVER
// travel over this link. The phone is a REMOTE: a dashboard + control surface.
//
// Transport = a private Discord channel (the "relay") reached through a WEBHOOK,
// so there is no server to rent and the host's real bot token stays on the PC.
// The host creates the webhook in the relay channel; the phone only ever holds
// that webhook's id + token (a low-value secret, scoped to this one channel,
// deleted on unpair). Everything carried is end to end encrypted with the
// pairing key, so the relay only ever holds ciphertext.
//
// Message flow (polling, not real time):
//   host -> phone : the host posts ONE state message THROUGH THE WEBHOOK, then
//                   edits it in place; the phone re-reads it by id via
//                   GET /webhooks/{id}/{token}/messages/{stateMessageId}.
//                   (A webhook can read back only its own messages, by id.)
//                   Because the phone reads only that ONE fixed id, host->phone
//                   is NEVER chunked: a state envelope that exceeds
//                   LINK_MAX_CT_CHARS is carried as a single ATTACHMENT on that
//                   message instead of in its content. The GET returns a fresh
//                   signed attachment URL each time, which the phone fetches.
//                   The ack message works the same way.
//   phone -> host : the phone POSTs a command through the webhook; the host's
//                   bot receives it over the gateway (needs MESSAGE_CONTENT).
//                   Each POST is a NEW message the bot sees, so phone->host MAY
//                   chunk a large payload across posts (mid/part/parts).
//   acks          : the host writes them into the edited state message, or into
//                   a second fixed ackMessageId; the phone cannot discover new
//                   messages, so nothing relies on listing the channel.
//
// Nothing imports this yet: it is the shared vocabulary the desktop `link`
// module and the mobile app will both build against.

export const LINK_PROTOCOL_VERSION = 1

export type LinkRole = 'host' | 'remote'

/** Keep state edits above this interval, and group patches, to respect Discord rate limits. */
export const LINK_STATE_MIN_EDIT_MS = 2000
/** Max ciphertext chars in a message's content before it must move to an attachment (host->phone) or be chunked (phone->host). */
export const LINK_MAX_CT_CHARS = 1800
/**
 * The host re-edits the state message at least this often even with no change,
 * and BUMPS `seq` each time, so the phone can detect a dead host WITHOUT
 * comparing clocks (it measures time since the last new seq it received).
 */
export const LINK_STATE_HEARTBEAT_MS = 15000
/** The phone treats the host as OFFLINE after this long with no new seq (not an absolute-clock comparison on `at`). */
export const LINK_STALE_AFTER_MS = 45000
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
// plaintext parts in `part` order to rebuild the JSON. Only phone->host chunks.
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
  // ---- chunking, for payloads over the Discord 2000-char limit ----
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

// ---- pairing ---------------------------------------------------------------
/**
 * What the QR carries. The host creates the relay webhook and the two fixed
 * messages, then encodes this object. The typed fallback is NOT a short code:
 * it is base64(JSON(LinkPairing)) copied and pasted whole, because a short code
 * cannot carry the 256-bit key without becoming guessable offline from the
 * relay. A pairing payload is single use and short lived on the host side.
 */
export interface LinkPairing {
  v: number
  /** relay channel id (host-owned) */
  channelId: string
  /** relay webhook id */
  webhookId: string
  /** relay webhook token: a secret, scoped to this one channel, DELETED on unpair */
  webhookToken: string
  /** message the host posts + edits (via the webhook) to publish state */
  stateMessageId: string
  /** message the host writes command acks into */
  ackMessageId: string
  /** base64 256-bit AES-GCM key (end to end) */
  key: string
}

/** What the desktop renderer shows for the link module (no secrets). */
export interface LinkUiState {
  /** the module's own on/off */
  enabled: boolean
  /** a pairing exists (webhook + key stored) */
  paired: boolean
  /** safeStorage usable (else pairing is refused) */
  encryptionAvailable: boolean
  /** vault bot used as the relay listener */
  botId: string | null
  /** relay channel id */
  channelId: string | null
  /** number of bots the host would publish */
  botCount: number
  /** live listener status for the relay bot: 'offline' | 'connecting' | 'live' | 'error' */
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
  /** Mint a pairing for the chosen bot + relay channel; returns the base64 payload for the QR / pasted code. */
  beginPair(botId: string, channelId: string): Promise<{ payload: string }>
  unpair(): Promise<LinkUiState>
  onEvent(cb: (s: LinkUiState) => void): () => void
}
