import { EventEmitter } from 'node:events'
import WebSocket from 'ws'

// The bot gateway hub: keeps AT MOST ONE live gateway connection per bot,
// shared by every script that drives that bot, reference-counted by consumer
// id. Each consumer declares the gateway intents it needs; the hub connects
// with the UNION of all consumers' intents and reconnects when that union
// grows (e.g. a second script needs GUILD_MEMBERS on a bot that was online with
// only GUILDS). Gateway dispatches are fanned out to every consumer's handlers.
//
// This generalises the per-module gateway clients (one new socket per script)
// into a single shared connection, so N scripts on one bot cost one login.
//
// Emits 'change' whenever a connection appears, changes state or goes away, so
// the Bot Hub panel can live-update.

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json'

export type BotLink = 'offline' | 'connecting' | 'live' | 'error'

export interface BotSelf {
  id: string
  username: string
  avatar: string | null
}

export interface BotGuildInfo {
  id: string
  name: string
  icon: string | null
  memberCount: number | null
}

export interface BotMemberAdd {
  guildId: string
  userId: string
  username: string
  globalName: string | null
  memberCount: number | null
}

/** A presence a consumer wants its shared bot to show (op 2/op 3). */
export interface BotPresence {
  status: 'online' | 'idle' | 'dnd' | 'invisible'
  activityType: 'PLAYING' | 'STREAMING' | 'LISTENING' | 'WATCHING' | 'COMPETING'
  activityText: string
  activityUrl: string
}

const ACTIVITY_TYPE: Record<BotPresence['activityType'], number> = {
  PLAYING: 0,
  STREAMING: 1,
  LISTENING: 2,
  WATCHING: 3,
  COMPETING: 5
}

/** A message-component (button/select) interaction, op 0 INTERACTION_CREATE. */
export interface BotInteraction {
  id: string
  token: string
  appId: string
  guildId: string | null
  channelId: string | null
  messageId: string | null
  customId: string
  userId: string
  username: string
  /** True when this is a modal submission (type 5) rather than a component click (type 3). */
  isModalSubmit?: boolean
  /** Modal text-input values, keyed by their custom_id (only on modal submits). */
  fields?: Record<string, string>
}

/**
 * A guild message, op 0 MESSAGE_CREATE. Reading `content` needs the privileged
 * MESSAGE_CONTENT intent; `memberRoleIds` lets a consumer resolve permissions
 * from the gateway payload without an extra REST call.
 */
export interface BotMessage {
  id: string
  guildId: string | null
  channelId: string
  authorId: string
  authorBot: boolean
  authorName: string
  content: string
  memberRoleIds: string[]
  mentionIds: string[]
  mentionEveryone: boolean
  /** The message this one replies to, if any. */
  referenceMessageId: string | null
  /** Number of attachments (for selfie/pic-only channels). */
  attachments: number
  /** Message type: 0 normal, 19 reply, anything else is a system notice. */
  type?: number
  /** Server nickname, else global name, else username. */
  displayName?: string
  /** Display names of the mentioned users. */
  mentionNames?: Record<string, string>
}

/**
 * An audit-log entry, op 0 GUILD_AUDIT_LOG_ENTRY_CREATE. Carries the executor
 * (`userId`) of every logged server action, so an antiraid can see who did
 * what. Needs the GUILD_MODERATION intent and the bot's View Audit Log perm.
 */
export interface BotAuditEntry {
  id: string
  guildId: string
  /** Discord audit-log action type (1 guild update, 10/11/12 channel, 20 kick,
   * 22 ban, 23 unban, 25 role update, 27 disconnect, 28 bot add, 30/31/32 role,
   * 50/51/52 webhook, ...). */
  actionType: number
  /** Who performed the action. */
  userId: string | null
  /** The action's target (channel/role/member/...). */
  targetId: string | null
  reason: string | null
}

/** A deleted message, op 0 MESSAGE_DELETE (only ids are given by the gateway). */
export interface BotMessageDelete {
  id: string
  channelId: string
  guildId: string | null
}

/** An edited message, op 0 MESSAGE_UPDATE. `content` needs MESSAGE_CONTENT. */
export interface BotMessageUpdate {
  id: string
  channelId: string
  guildId: string | null
  authorId: string | null
  /** author.bot from the payload. Bot messages fire MESSAGE_UPDATE when their
   *  embeds/components resolve as a channel loads, so this lets the logger drop
   *  them instead of spamming an edit entry for every bot card on channel open. */
  authorBot: boolean
  content: string
}

/** A voice-state change, op 0 VOICE_STATE_UPDATE; `channelId` null = left. */
export interface BotVoiceState {
  guildId: string | null
  userId: string
  channelId: string | null
  /** null when the payload does not say who the user is. */
  bot?: boolean | null
  /** The voice session the state belongs to. */
  sessionId?: string
  /** Server nickname, else global name, else username. */
  name?: string
}

/** A slash command (or its autocomplete), op 0 INTERACTION_CREATE types 2 and 4. */
export interface BotCommand {
  id: string
  token: string
  appId: string
  guildId: string | null
  channelId: string | null
  commandId: string
  name: string
  options: Record<string, string>
  /** The option being typed, only for autocomplete. */
  focused: string | null
  userId: string
  displayName: string
  /** The member's Discord language, e.g. 'fr'. */
  locale: string
  /** Whether the member may move others between voice channels. */
  canMove: boolean
  autocomplete: boolean
}

/** A member change, op 0 GUILD_MEMBER_UPDATE (roles, boost, nick). */
export interface BotMemberUpdate {
  guildId: string
  userId: string
  username: string
  nick: string | null
  roles: string[]
  premiumSince: string | null
}

/** A member who left or was removed, op 0 GUILD_MEMBER_REMOVE. */
export interface BotMemberRemove {
  guildId: string
  userId: string
  username: string
}

export interface BotHandlers {
  onReady?: (self: BotSelf) => void
  onGuilds?: (guilds: BotGuildInfo[]) => void
  onMemberAdd?: (m: BotMemberAdd) => void
  onMemberUpdate?: (m: BotMemberUpdate) => void
  onMemberRemove?: (m: BotMemberRemove) => void
  onInteraction?: (i: BotInteraction) => void
  onMessage?: (m: BotMessage) => void
  onMessageDelete?: (m: BotMessageDelete) => void
  onMessageUpdate?: (m: BotMessageUpdate) => void
  onVoiceState?: (v: BotVoiceState) => void
  onAuditLog?: (e: BotAuditEntry) => void
  onStatus?: (link: BotLink, detail: string | null) => void
  onCommand?: (c: BotCommand) => void
  /** Raw VOICE_STATE_UPDATE / VOICE_SERVER_UPDATE, for a voice connection. */
  onVoiceGateway?: (type: 'VOICE_STATE_UPDATE' | 'VOICE_SERVER_UPDATE', data: Record<string, unknown>) => void
}

type Json = Record<string, unknown>

interface Consumer {
  intents: number
  handlers: BotHandlers
  presence: BotPresence | null
}

interface Conn {
  token: string
  ws: WebSocket | null
  link: BotLink
  detail: string | null
  self: BotSelf | null
  guilds: Map<string, BotGuildInfo>
  counts: Map<string, number>
  consumers: Map<string, Consumer>
  connectedIntents: number
  seq: number | null
  acked: boolean
  attempt: number
  heartbeatTimer: ReturnType<typeof setInterval> | null
  jitterTimer: ReturnType<typeof setTimeout> | null
  reconnectTimer: ReturnType<typeof setTimeout> | null
  stopped: boolean
  /** A lasting cause (refused intents or token, daily limit), kept until a connection succeeds. */
  problem: string | null
  /** Discord refused this token: not tried again on its own. */
  refused: boolean
  /** When the current socket became ready, 0 before that. */
  readyAt: number
  /** guildId → userId → who sits in which voice channel (needs GUILD_VOICE_STATES). */
  voice: Map<string, Map<string, { channelId: string; bot: boolean | null }>>
}

function displayNameOf(member: Json | undefined, user: Json): string {
  return String(member?.['nick'] ?? user['global_name'] ?? user['username'] ?? 'membre')
}

function parseCommand(d: Json, autocomplete: boolean): BotCommand | null {
  const data = d['data'] as Json | undefined
  const member = d['member'] as Json | undefined
  const user = (member?.['user'] ?? d['user']) as Json | undefined
  if (!data || typeof data['name'] !== 'string' || !user || typeof user['id'] !== 'string') return null
  const options: Record<string, string> = {}
  let focused: string | null = null
  for (const o of (data['options'] as Json[] | undefined) ?? []) {
    options[String(o['name'])] = String(o['value'] ?? '')
    if (o['focused'] === true) focused = String(o['name'])
  }
  return {
    id: String(d['id']),
    token: String(d['token']),
    appId: String(d['application_id']),
    guildId: typeof d['guild_id'] === 'string' ? d['guild_id'] : null,
    channelId: typeof d['channel_id'] === 'string' ? d['channel_id'] : null,
    commandId: String(data['id']),
    name: data['name'],
    options,
    focused,
    userId: user['id'],
    displayName: displayNameOf(member, user),
    locale: typeof d['locale'] === 'string' ? d['locale'] : '',
    // MOVE_MEMBERS or ADMINISTRATOR, as computed by Discord for this channel.
    canMove: (BigInt(typeof member?.['permissions'] === 'string' ? member['permissions'] : 0) & ((1n << 24n) | (1n << 3n))) !== 0n,
    autocomplete
  }
}

/** Shortest time between two identifications of one bot. */
const SPACING_MS = 5000
const STABLE_MS = 60_000
/** Longest an identification is held back. */
const HOLD_MS = 3000
const PROBE_MS = 5000
const DAY_MS = 24 * 3600_000
/** Past this many in 24 hours, one more every ten minutes only: 344 a day at most. */
const DAILY_IDENTIFICATIONS = 200
const SLOWED_MS = 10 * 60_000

class BotHub extends EventEmitter {
  /** Kept by token, across releases of the bot. */
  private readonly identifications = new Map<string, number[]>()
  private conns = new Map<string, Conn>()
  /** First identifications waiting for a tool still finding out its intents. */
  private readonly holds = new Map<string, Promise<void>>()

  /**
   * Widening the intents of a connected bot takes it offline: a tool that does
   * not know its own yet makes the next identification wait, HOLD_MS at most.
   * Returns what lets it go.
   */
  hold(botId: string): () => void {
    let done!: () => void
    const held = new Promise<void>((resolve) => (done = resolve))
    this.holds.set(botId, held)
    const release = (): void => {
      clearTimeout(timer)
      if (this.holds.get(botId) === held) this.holds.delete(botId)
      done()
    }
    const timer = setTimeout(release, HOLD_MS)
    return release
  }

  /** Who is in voice on a server, as far as the gateway has told. */
  voiceStatesOf(botId: string, guildId: string): ReadonlyMap<string, { channelId: string; bot: boolean | null }> {
    return this.conns.get(botId)?.voice.get(guildId) ?? new Map()
  }

  /** Whether the server's voice states have arrived on the current gateway session. */
  voiceKnown(botId: string, guildId: string): boolean {
    return this.conns.get(botId)?.voice.has(guildId) ?? false
  }

  /** The union of the intents every user of this bot asks for. */
  intentsOf(botId: string): number {
    const c = this.conns.get(botId)
    return c ? this.unionIntents(c) : 0
  }

  /**
   * Whether the gateway still answers. A dead network closes nothing: a
   * heartbeat left unanswered drops the socket, which starts a reconnection.
   */
  verify(botId: string): Promise<boolean> {
    const c = this.conns.get(botId)
    const ws = c?.ws
    if (!c || !ws || c.link !== 'live') return Promise.resolve(false)
    c.acked = false
    this.send(c, { op: 1, d: c.seq })
    return new Promise((resolve) =>
      setTimeout(() => {
        if (c.ws !== ws) return resolve(false)
        if (!c.acked) ws.terminate()
        resolve(c.acked)
      }, PROBE_MS)
    )
  }

  /** Send a gateway payload (op 4 voice state) on the shared socket. */
  sendGateway(botId: string, payload: Json): boolean {
    const c = this.conns.get(botId)
    if (!c?.ws || c.link !== 'live') return false
    this.send(c, payload)
    return true
  }

  statusOf(botId: string): { link: BotLink; detail: string | null } {
    const c = this.conns.get(botId)
    if (!c) return { link: 'offline', detail: null }
    return c.problem ? { link: 'error', detail: c.problem } : { link: c.link, detail: c.detail }
  }

  guildCount(botId: string): number {
    const c = this.conns.get(botId)
    return c ? c.guilds.size : 0
  }

  guildsOf(botId: string): BotGuildInfo[] {
    const c = this.conns.get(botId)
    return c ? Array.from(c.guilds.values()) : []
  }

  selfOf(botId: string): BotSelf | null {
    return this.conns.get(botId)?.self ?? null
  }

  consumersOf(botId: string): string[] {
    const c = this.conns.get(botId)
    return c ? Array.from(c.consumers.keys()) : []
  }

  private emitChange(): void {
    this.emit('change')
  }

  private unionIntents(c: Conn): number {
    let i = 0
    for (const cons of c.consumers.values()) i |= cons.intents
    return i
  }

  /** The presence to show: the first consumer that asked for one, else neutral. */
  private activePresence(c: Conn): BotPresence | null {
    for (const cons of c.consumers.values()) if (cons.presence) return cons.presence
    return null
  }

  /** Gateway presence payload (op 2 `d.presence` / op 3 `d`). */
  private presencePayload(c: Conn): Json {
    const p = this.activePresence(c)
    if (!p) return { status: 'online', since: 0, activities: [], afk: false }
    const activities: Json[] = []
    if (p.activityText) {
      const act: Json = { name: p.activityText, type: ACTIVITY_TYPE[p.activityType] ?? 3 }
      if ((ACTIVITY_TYPE[p.activityType] ?? 3) === 1 && p.activityUrl) act['url'] = p.activityUrl
      activities.push(act)
    }
    return { status: p.status || 'online', since: 0, activities, afk: false }
  }

  /**
   * Update one consumer's desired presence. If the shared socket is live, the
   * new presence is pushed immediately (op 3) without reconnecting.
   */
  setPresence(botId: string, consumerId: string, presence: BotPresence | null): void {
    const c = this.conns.get(botId)
    if (!c) return
    const cons = c.consumers.get(consumerId)
    if (!cons) return
    cons.presence = presence
    if (c.ws && c.link === 'live') this.send(c, { op: 3, d: this.presencePayload(c) })
  }

  /**
   * Register `consumerId` as a user of `botId`, keeping the shared gateway
   * connected with at least `intents`. Safe to call repeatedly: it refreshes the
   * consumer's handlers/intents and reconnects only when the needed intents
   * widen while already connected.
   */
  acquire(
    botId: string,
    consumerId: string,
    token: string,
    intents: number,
    handlers: BotHandlers,
    presence: BotPresence | null = null
  ): void {
    if (!botId || !token) return
    let c = this.conns.get(botId)
    if (!c) {
      c = {
        token,
        ws: null,
        link: 'offline',
        detail: null,
        self: null,
        guilds: new Map(),
        counts: new Map(),
        voice: new Map(),
        consumers: new Map(),
        connectedIntents: 0,
        seq: null,
        acked: true,
        attempt: 0,
        heartbeatTimer: null,
        jitterTimer: null,
          reconnectTimer: null,
        readyAt: 0,
        stopped: false,
        problem: null,
        refused: false
      }
      this.conns.set(botId, c)
    }
    // A new token, or a script switched on again, is worth another try.
    if (c.refused && (token !== c.token || !c.consumers.has(consumerId))) c.refused = false
    c.token = token
    c.stopped = false
    c.consumers.set(consumerId, { intents, handlers, presence })

    const needed = this.unionIntents(c)
    if (!c.ws && !c.refused && c.link !== 'connecting') {
      this.connect(botId)
    } else if (c.ws && (needed & ~c.connectedIntents) !== 0) {
      // A new consumer needs intents the live socket did not identify with.
      this.reconnect(botId)
    }
    this.emitChange()
  }

  /** Drop one consumer. When the last one leaves, the shared socket is closed. */
  release(botId: string, consumerId: string): void {
    const c = this.conns.get(botId)
    if (!c) return
    if (!c.consumers.delete(consumerId)) return
    if (c.consumers.size === 0) this.teardown(botId)
    else this.emitChange()
  }

  private clearTimers(c: Conn): void {
    if (c.heartbeatTimer) {
      clearInterval(c.heartbeatTimer)
      c.heartbeatTimer = null
    }
    if (c.jitterTimer) {
      clearTimeout(c.jitterTimer)
      c.jitterTimer = null
    }
  }

  private teardown(botId: string): void {
    const c = this.conns.get(botId)
    if (!c) return
    c.stopped = true
    this.clearTimers(c)
    if (c.reconnectTimer) {
      clearTimeout(c.reconnectTimer)
      c.reconnectTimer = null
    }
    try {
      c.ws?.close()
    } catch {
      /* noop */
    }
    c.ws = null
    this.conns.delete(botId)
    this.emitChange()
  }

  private setStatus(c: Conn, link: BotLink, detail: string | null): void {
    c.link = link
    c.detail = detail
    if (link === 'live') c.problem = null
    else if (link === 'error') c.problem = detail
    this.fan(c, (h) => h.onStatus?.(link, detail))
    this.emitChange()
  }

  private reconnect(botId: string): void {
    const c = this.conns.get(botId)
    if (!c) return
    try {
      c.ws?.close()
    } catch {
      /* noop */
    }
    c.ws = null
    this.clearTimers(c)
    this.connect(botId)
  }

  private send(c: Conn, payload: Json): void {
    try {
      c.ws?.send(JSON.stringify(payload))
    } catch {
      /* socket may be closing */
    }
  }

  private identify(botId: string): void {
    const c = this.conns.get(botId)
    if (!c) return
    this.identifications.set(c.token, [...this.recentIdentifications(c.token), Date.now()])
    const intents = this.unionIntents(c)
    c.connectedIntents = intents
    c.voice.clear()
    this.send(c, {
      op: 2,
      d: {
        token: c.token,
        intents,
        properties: { os: 'linux', browser: 'darling', device: 'darling' },
        compress: false,
        large_threshold: 50,
        presence: this.presencePayload(c)
      }
    })
  }

  private startHeartbeat(botId: string, intervalMs: number): void {
    const c = this.conns.get(botId)
    if (!c) return
    this.clearTimers(c)
    c.acked = true
    const beat = (): void => {
      if (!c.acked) {
        try {
          c.ws?.terminate()
        } catch {
          /* noop */
        }
        return
      }
      c.acked = false
      this.send(c, { op: 1, d: c.seq })
    }
    c.jitterTimer = setTimeout(
      () => {
        beat()
        c.heartbeatTimer = setInterval(beat, intervalMs)
      },
      Math.floor(intervalMs * Math.random())
    )
  }

  /** When this token identified in the last 24 hours: Discord allows 1000. */
  private recentIdentifications(token: string): number[] {
    return (this.identifications.get(token) ?? []).filter((at) => Date.now() - at < DAY_MS)
  }

  private dispatch(botId: string, name: string, data: unknown): void {
    const c = this.conns.get(botId)
    if (!c || !data || typeof data !== 'object') return
    const d = data as Json
    if (name === 'READY') {
      c.readyAt = Date.now()
      const u = d['user'] as Json | undefined
      if (u && typeof u['id'] === 'string') {
        c.self = {
          id: u['id'] as string,
          username: String(u['username'] ?? 'bot'),
          avatar: typeof u['avatar'] === 'string' ? (u['avatar'] as string) : null
        }
        const self = c.self
        this.fan(c, (h) => h.onReady?.(self))
      }
      this.setStatus(c, 'live', null)
    } else if (name === 'GUILD_CREATE') {
      const id = typeof d['id'] === 'string' ? (d['id'] as string) : null
      if (!id) return
      const count = typeof d['member_count'] === 'number' ? (d['member_count'] as number) : null
      if (count != null) c.counts.set(id, count)
      c.guilds.set(id, {
        id,
        name: typeof d['name'] === 'string' ? (d['name'] as string) : id,
        icon: typeof d['icon'] === 'string' ? (d['icon'] as string) : null,
        memberCount: count
      })
      const list = Array.from(c.guilds.values())
      const bots = new Map<string, boolean>()
      for (const m of (d['members'] as Json[] | undefined) ?? []) {
        const u = m['user'] as Json | undefined
        if (u && typeof u['id'] === 'string') bots.set(u['id'] as string, u['bot'] === true)
      }
      const states = new Map<string, { channelId: string; bot: boolean | null }>()
      for (const v of (d['voice_states'] as Json[] | undefined) ?? []) {
        const uid = v['user_id']
        const cid = v['channel_id']
        if (typeof uid === 'string' && typeof cid === 'string') states.set(uid, { channelId: cid, bot: bots.get(uid) ?? null })
      }
      c.voice.set(id, states)
      this.fan(c, (h) => h.onGuilds?.(list))
      this.emitChange()
    } else if (name === 'VOICE_SERVER_UPDATE') {
      this.fan(c, (h) => h.onVoiceGateway?.('VOICE_SERVER_UPDATE', d))
    } else if (name === 'GUILD_DELETE') {
      const id = typeof d['id'] === 'string' ? (d['id'] as string) : null
      if (id && d['unavailable'] !== true) {
        c.guilds.delete(id)
        c.counts.delete(id)
        c.voice.delete(id)
        const list = Array.from(c.guilds.values())
        this.fan(c, (h) => h.onGuilds?.(list))
        this.emitChange()
      }
    } else if (name === 'GUILD_MEMBER_ADD') {
      const guildId = typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      const user = d['user'] as Json | undefined
      if (!guildId || !user || typeof user['id'] !== 'string') return
      const prev = c.counts.get(guildId)
      const next = prev != null ? prev + 1 : null
      if (next != null) {
        c.counts.set(guildId, next)
        const g = c.guilds.get(guildId)
        if (g) g.memberCount = next
      }
      const m: BotMemberAdd = {
        guildId,
        userId: user['id'] as string,
        username: String(user['username'] ?? 'membre'),
        globalName: typeof user['global_name'] === 'string' ? (user['global_name'] as string) : null,
        memberCount: next
      }
      this.fan(c, (h) => h.onMemberAdd?.(m))
    } else if (name === 'INTERACTION_CREATE') {
      // Message-component (type 3 = buttons/selects) and modal-submit (type 5)
      // interactions; neither is gated by a privileged intent.
      const itype = Number(d['type'])
      if (itype === 2 || itype === 4) {
        const cmd = parseCommand(d, itype === 4)
        if (cmd) this.fan(c, (h) => h.onCommand?.(cmd))
        return
      }
      if (itype !== 3 && itype !== 5) return
      const data2 = d['data'] as Json | undefined
      const customId = typeof data2?.['custom_id'] === 'string' ? (data2['custom_id'] as string) : ''
      if (!customId) return
      const member = d['member'] as Json | undefined
      const user = (member?.['user'] as Json | undefined) ?? (d['user'] as Json | undefined)
      if (!user || typeof user['id'] !== 'string') return
      const msgRef = d['message'] as Json | undefined
      // Modal submit: collect each text input's custom_id -> value.
      let fields: Record<string, string> | undefined
      if (itype === 5 && Array.isArray(data2?.['components'])) {
        fields = {}
        for (const row of data2!['components'] as Json[]) {
          for (const comp of (row['components'] as Json[] | undefined) ?? []) {
            if (typeof comp['custom_id'] === 'string') fields[comp['custom_id'] as string] = String(comp['value'] ?? '')
          }
        }
      }
      const inter: BotInteraction = {
        id: String(d['id']),
        token: String(d['token']),
        appId: String(d['application_id']),
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null,
        channelId: typeof d['channel_id'] === 'string' ? (d['channel_id'] as string) : null,
        messageId: msgRef && typeof msgRef['id'] === 'string' ? (msgRef['id'] as string) : null,
        customId,
        userId: user['id'] as string,
        username: String(user['username'] ?? 'membre'),
        isModalSubmit: itype === 5,
        fields
      }
      this.fan(c, (h) => h.onInteraction?.(inter))
    } else if (name === 'MESSAGE_CREATE') {
      const author = d['author'] as Json | undefined
      if (!author || typeof author['id'] !== 'string') return
      const member = d['member'] as Json | undefined
      const mentions = Array.isArray(d['mentions']) ? (d['mentions'] as Json[]) : []
      const ref = d['message_reference'] as Json | undefined
      const msg: BotMessage = {
        id: String(d['id']),
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null,
        channelId: String(d['channel_id']),
        authorId: author['id'] as string,
        authorBot: author['bot'] === true,
        authorName: String(author['username'] ?? 'membre'),
        content: typeof d['content'] === 'string' ? (d['content'] as string) : '',
        memberRoleIds: member && Array.isArray(member['roles']) ? (member['roles'] as string[]) : [],
        mentionIds: mentions.filter((u) => typeof u['id'] === 'string').map((u) => u['id'] as string),
        mentionEveryone: d['mention_everyone'] === true,
        referenceMessageId: ref && typeof ref['message_id'] === 'string' ? (ref['message_id'] as string) : null,
        attachments: Array.isArray(d['attachments']) ? (d['attachments'] as unknown[]).length : 0,
        type: typeof d['type'] === 'number' ? (d['type'] as number) : 0,
        displayName: displayNameOf(member, author),
        mentionNames: Object.fromEntries(
          mentions.map((u) => [String(u['id']), displayNameOf(u['member'] as Json | undefined, u)])
        )
      }
      this.fan(c, (h) => h.onMessage?.(msg))
    } else if (name === 'GUILD_AUDIT_LOG_ENTRY_CREATE') {
      const guildId = typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      if (!guildId || typeof d['action_type'] !== 'number') return
      const entry: BotAuditEntry = {
        id: String(d['id'] ?? ''),
        guildId,
        actionType: d['action_type'] as number,
        userId: typeof d['user_id'] === 'string' ? (d['user_id'] as string) : null,
        targetId: typeof d['target_id'] === 'string' ? (d['target_id'] as string) : null,
        reason: typeof d['reason'] === 'string' ? (d['reason'] as string) : null
      }
      this.fan(c, (h) => h.onAuditLog?.(entry))
    } else if (name === 'MESSAGE_DELETE') {
      if (typeof d['id'] !== 'string' || typeof d['channel_id'] !== 'string') return
      const del: BotMessageDelete = {
        id: d['id'] as string,
        channelId: d['channel_id'] as string,
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      }
      this.fan(c, (h) => h.onMessageDelete?.(del))
    } else if (name === 'MESSAGE_UPDATE') {
      if (typeof d['id'] !== 'string' || typeof d['channel_id'] !== 'string') return
      const author = d['author'] as Json | undefined
      const upd: BotMessageUpdate = {
        id: d['id'] as string,
        channelId: d['channel_id'] as string,
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null,
        authorId: author && typeof author['id'] === 'string' ? (author['id'] as string) : null,
        authorBot: !!(author && author['bot'] === true),
        content: typeof d['content'] === 'string' ? (d['content'] as string) : ''
      }
      this.fan(c, (h) => h.onMessageUpdate?.(upd))
    } else if (name === 'VOICE_STATE_UPDATE') {
      const user = d['user_id']
      if (typeof user !== 'string') return
      const who = (d['member'] as Json | undefined)?.['user'] as Json | undefined
      const vs: BotVoiceState = {
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null,
        userId: user,
        channelId: typeof d['channel_id'] === 'string' ? (d['channel_id'] as string) : null,
        bot: who ? who['bot'] === true : null,
        name: who ? displayNameOf(d['member'] as Json, who) : undefined,
        sessionId: typeof d['session_id'] === 'string' ? (d['session_id'] as string) : undefined
      }
      if (vs.guildId) {
        let states = c.voice.get(vs.guildId)
        if (!states) c.voice.set(vs.guildId, (states = new Map()))
        if (vs.channelId) states.set(user, { channelId: vs.channelId, bot: vs.bot ?? states.get(user)?.bot ?? null })
        else states.delete(user)
      }
      this.fan(c, (h) => h.onVoiceGateway?.('VOICE_STATE_UPDATE', d))
      this.fan(c, (h) => h.onVoiceState?.(vs))
    } else if (name === 'GUILD_MEMBER_UPDATE') {
      const guildId = typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      const user = d['user'] as Json | undefined
      if (!guildId || !user || typeof user['id'] !== 'string') return
      const upd: BotMemberUpdate = {
        guildId,
        userId: user['id'] as string,
        username: String(user['username'] ?? 'membre'),
        nick: typeof d['nick'] === 'string' ? (d['nick'] as string) : null,
        roles: Array.isArray(d['roles']) ? (d['roles'] as string[]) : [],
        premiumSince: typeof d['premium_since'] === 'string' ? (d['premium_since'] as string) : null
      }
      this.fan(c, (h) => h.onMemberUpdate?.(upd))
    } else if (name === 'GUILD_MEMBER_REMOVE') {
      const guildId = typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      const user = d['user'] as Json | undefined
      if (!guildId || !user || typeof user['id'] !== 'string') return
      const prev = c.counts.get(guildId)
      if (prev != null) {
        c.counts.set(guildId, Math.max(0, prev - 1))
        const g = c.guilds.get(guildId)
        if (g) g.memberCount = Math.max(0, prev - 1)
      }
      const rem: BotMemberRemove = { guildId, userId: user['id'] as string, username: String(user['username'] ?? 'membre') }
      this.fan(c, (h) => h.onMemberRemove?.(rem))
    }
  }

  private scheduleReconnect(botId: string): void {
    const c = this.conns.get(botId)
    if (!c || c.stopped) return
    this.setStatus(c, 'connecting', c.detail)
    const delay =
      Math.min(2 ** Math.min(c.attempt, 5), 30) * 1000 + Math.floor(Math.random() * 1500)
    c.attempt++
    c.reconnectTimer = setTimeout(() => this.connect(botId), delay)
  }

  private connect(botId: string): void {
    const c = this.conns.get(botId)
    if (!c || c.stopped) return
    if (c.reconnectTimer) clearTimeout(c.reconnectTimer)
    c.reconnectTimer = null
    // Never two identifications of a bot close together; past the daily limit, rarely.
    const past = this.recentIdentifications(c.token)
    const slowed = past.length >= DAILY_IDENTIFICATIONS
    const wait = (past[past.length - 1] ?? -DAY_MS) + (slowed ? SLOWED_MS : SPACING_MS) - Date.now()
    if (wait > 0) {
      c.reconnectTimer = setTimeout(() => this.connect(botId), wait)
      if (slowed) this.setStatus(c, 'error', 'trop-de-connexions')
      else this.setStatus(c, 'connecting', c.detail)
      return
    }
    c.readyAt = 0
    this.setStatus(c, 'connecting', null)
    let ws: WebSocket
    try {
      ws = new WebSocket(GATEWAY_URL)
    } catch {
      this.scheduleReconnect(botId)
      return
    }
    c.ws = ws
    // Not identified yet: a consumer coming now is counted, no reconnection.
    c.connectedIntents = -1

    ws.on('message', (raw: WebSocket.RawData) => {
      if (c.ws !== ws) return // stale socket after reconnect/teardown
      let msg: Json
      try {
        msg = JSON.parse(raw.toString()) as Json
      } catch {
        return
      }
      if (typeof msg['s'] === 'number') c.seq = msg['s'] as number
      const op = msg['op']
      if (op === 10) {
        const hb = ((msg['d'] as Json)?.['heartbeat_interval'] as number) ?? 41250
        this.startHeartbeat(botId, hb)
        const held = this.holds.get(botId)
        if (!held) this.identify(botId)
        else void held.then(() => c.ws === ws && this.identify(botId))
      } else if (op === 11) {
        c.acked = true
      } else if (op === 1) {
        this.send(c, { op: 1, d: c.seq })
      } else if (op === 7 || op === 9) {
        try {
          ws.close()
        } catch {
          /* noop */
        }
      } else if (op === 0 && typeof msg['t'] === 'string') {
        this.dispatch(botId, msg['t'] as string, msg['d'])
      }
    })

    ws.on('close', (code: number) => {
      // Ignore a stale socket: after a reconnect (e.g. a consumer widened the
      // intents) the previous socket closes a moment later. If we let it run,
      // it would clear the NEW socket's heartbeat timers and schedule yet
      // another reconnect, zombie-killing each fresh connection ~45s later in
      // an endless loop. Only the current socket's close drives the reconnect.
      if (c.ws !== ws) return
      this.clearTimers(c)
      c.ws = null
      if (c.stopped) return
      // Only a connection that lasted starts the backoff over: one accepted and
      // then closed at once must not.
      if (c.readyAt && Date.now() - c.readyAt >= STABLE_MS) c.attempt = 0
      c.readyAt = 0
      // 4014 = disallowed (privileged) intents not enabled in the dev portal.
      if (code === 4014) {
        this.setStatus(c, 'error', 'intents-privilegies-desactives')
      }
      // 4004 = the token is no longer accepted: retrying it cannot work.
      if (code === 4004) {
        c.refused = true
        this.setStatus(c, 'error', 'token-refuse')
        return
      }
      this.scheduleReconnect(botId)
    })

    ws.on('error', () => {
      // 'close' fires after 'error'; let it drive the reconnect.
    })
  }

  disconnectAll(): void {
    for (const botId of Array.from(this.conns.keys())) this.teardown(botId)
  }

  /** Fan out to every consumer; one throwing handler must not starve the others. */
  private fan(c: Conn, call: (h: BotHandlers) => void): void {
    for (const [id, cons] of c.consumers) {
      try {
        call(cons.handlers)
      } catch (e) {
        console.error(`[bot-hub] handler ${id}`, e)
      }
    }
  }
}

export const botHub = new BotHub()
export default botHub
