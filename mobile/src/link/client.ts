// The phone side of the link (v2): a bot-free pub/sub relay.
//
// The phone holds ONE streaming subscription to the host->phone topic (push, not
// poll) and PUBLISHES commands + a hello/ping to the phone->host topic. An open
// subscription is free on a public relay; publishing is metered, so the phone
// publishes only on a real action (open, refresh, a command) and never on a timer.
//
// Liveness is point-in-time, not a heartbeat: opening or pulling to refresh
// sends a 'ping'; a fresh state back within LINK_STALE_AFTER_MS means the PC is
// up. The relay caps daily publishes, so there is deliberately no periodic ping.
import {
  LINK_PART_BYTES,
  LINK_PROTOCOL_VERSION,
  LINK_STALE_AFTER_MS,
  linkTopics,
  type LinkCommand,
  type LinkEnvelope,
  type LinkMessage,
  type LinkPairing,
  type LinkSchedDraft,
  type LinkSnapshot,
  type LinkSvmChannel,
  type LinkSvmChannelList,
  type LinkSvmNumber,
  type LinkSvmRole,
  type LinkSvmRoleList,
  type LinkSvmText,
  type LinkSvmToggle,
  type LinkSvmVoice,
  type LinkTwActivity,
  type LinkTwStatus
} from '@shared/link'
import { importKey, open, seal } from './crypto'

export interface Counters {
  /** next seq this phone will use */
  outSeq: number
  /** highest seq accepted from the host (single monotonic replay/freshness guard) */
  hostSeq: number
}
/**
 * outSeq starts at the current time, not 1: after a reinstall the phone has lost
 * its counter, and the PC refuses anything it has already gone past.
 */
export const newCounters = (): Counters => ({ outSeq: Date.now(), hostSeq: 0 })

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'revoked'
export type CmdError = 'timeout' | 'network' | 'refused'

export interface LinkView {
  status: LinkStatus
  snapshot: LinkSnapshot | null
  /** Last publish failed because of the phone's own connection. */
  networkError: boolean
  /** Local time of the last state received. */
  lastSeenAt: number | null
  /** Command keys with a publish in flight. */
  busy: string[]
}

/** A live subscription to one relay topic. */
export interface Subscription {
  stop(): void
}
/** The transport the client runs on: publish to a topic, subscribe to a topic. Injectable for tests. */
export interface Transport {
  publish(topic: string, body: string): Promise<void>
  subscribe(topic: string, onMessage: (body: string) => void, onStatus: (s: 'live' | 'connecting') => void): Subscription
}

export interface ClientDeps {
  transport: Transport
  counters: Counters
  saveCounters: (c: Counters) => Promise<void>
  onView: (v: LinkView) => void
  now?: () => number
  device?: string
}

export const ACK_TIMEOUT_MS = 20000
export const SWEEP_MS = 1000
// While not online, re-probe on this cadence so the phone reconnects on its own
// (must be > LINK_STALE_AFTER_MS so "offline" is still shown briefly in between).
export const RETRY_PROBE_MS = 20000
// 24 to match the host: a focused module's long list setting can span more than
// 8 relay messages once serialized (each part still fits one small relay message).
const CHUNK_MAX_PARTS = 24
const CHUNK_TTL_MS = 30000
/** Default plaintext bytes per outbound chunk (kept for tests; the shared value drives real sizing). */
export const PART_BYTES = 1000

interface Pending {
  key: string
  deadline: number
  done: (r: { ok: true } | { ok: false; error: CmdError; detail?: string }) => void
}
export type CmdResult = Parameters<Pending['done']>[0]

/** Split on code points so that no part breaks a surrogate pair. */
export function splitPlain(s: string, maxBytes = PART_BYTES): string[] {
  const size = new TextEncoder()
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of s) {
    const n = size.encode(ch).length
    if (bytes + n > maxBytes && cur) {
      out.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += n
  }
  out.push(cur)
  return out
}

/** Busy/override keys. Shared with the UI so its spinner matches a command in flight. */
export const sbKey = (id: string, accountId: string | null): string => (accountId ? `sb:${id}:${accountId}` : `sb:${id}`)
export const botKey = (botId: string): string => `bot:${botId}`
export const svmKey = (botId: string, guildId: string, key: string): string => `svm:${botId}:${guildId}:${key}`
export const svmNumKey = (botId: string, guildId: string, key: string): string => `svmn:${botId}:${guildId}:${key}`
export const svmModeKey = (botId: string, guildId: string): string => `svmm:${botId}:${guildId}`
export const svmPrefixKey = (botId: string, guildId: string): string => `svmp:${botId}:${guildId}`
export const svmFocusKey = (guildId: string | null): string => `svmfocus:${guildId ?? 'off'}`
export const svmChKey = (botId: string, guildId: string, key: string): string => `svmch:${botId}:${guildId}:${key}`
export const svmChListKey = (botId: string, guildId: string, key: string, channelId: string): string =>
  `svmcl:${botId}:${guildId}:${key}:${channelId}`
export const svmRoleKey = (botId: string, guildId: string, key: string): string => `svmr:${botId}:${guildId}:${key}`
export const svmRoleListKey = (botId: string, guildId: string, key: string, roleId: string): string =>
  `svmrl:${botId}:${guildId}:${key}:${roleId}`
export const svmBadwordsKey = (botId: string, guildId: string): string => `svmbw:${botId}:${guildId}`
export const svmTextKey = (botId: string, guildId: string, key: string): string => `svmtx:${botId}:${guildId}:${key}`
export const twPresenceKey = (botId: string): string => `twp:${botId}`
export const twNameKey = (botId: string): string => `twn:${botId}`
export const twKeepKey = (): string => 'twkeep'
export const sbFocusKey = (accountId: string | null): string => `sbfocus:${accountId ?? 'off'}`
export const sbSetKey = (id: string, accountId: string, key: string): string => `sbset:${id}:${accountId}:${key}`

export class LinkClient {
  private readonly topics: { toPhone: string; toHost: string }
  private readonly now: () => number
  private key: CryptoKey | null = null
  private c: Counters
  private running = false
  private gen = 0
  private sub: Subscription | null = null
  private sweep: ReturnType<typeof setInterval> | null = null
  private sendChain: Promise<unknown> = Promise.resolve()
  private readonly pending = new Map<string, Pending>()
  /** Value to show for a feature until a state newer than its seq arrives. */
  private readonly overrides = new Map<string, { on: boolean; afterSeq: number }>()
  /** Inbound chunk reassembly: mid -> parts. */
  private readonly chunks = new Map<string, { parts: number; got: Map<number, string>; at: number }>()
  private raw: LinkSnapshot | null = null
  private status: LinkStatus = 'connecting'
  private networkError = false
  private lastSeenAt: number | null = null
  /** When the last ping/open happened, to decide offline if no state answers it. */
  private pingAt = 0

  constructor(
    private readonly pairing: LinkPairing,
    private readonly deps: ClientDeps
  ) {
    this.topics = linkTopics(pairing)
    this.now = deps.now ?? Date.now
    this.c = { ...deps.counters }
  }

  /** Start, or restart after the app was in the background. */
  async resume(): Promise<void> {
    if (this.running || this.status === 'revoked') return
    this.running = true
    const gen = ++this.gen
    this.status = 'connecting'
    this.pingAt = this.now()
    this.emit()
    this.key ??= await importKey(this.pairing.key)
    if (gen !== this.gen) return
    this.sub = this.deps.transport.subscribe(
      this.topics.toPhone,
      (body) => this.onMessage(body),
      (s) => {
        if (s === 'live') this.networkError = false
        this.emit()
      }
    )
    this.sweep = setInterval(() => this.onSweep(), SWEEP_MS)
    // Ask for a fresh state right away (also our liveness probe).
    void this.sendHello()
  }

  pause(): void {
    this.running = false
    this.gen++
    this.sub?.stop()
    this.sub = null
    if (this.sweep) clearInterval(this.sweep)
    this.sweep = null
  }

  /** Pull to refresh: re-probe liveness. */
  async refresh(): Promise<void> {
    if (!this.running) return
    if (this.status === 'offline') this.status = 'connecting'
    this.pingAt = this.now()
    await this.sendPing()
    this.emit()
  }

  setFeature(id: string, on: boolean): Promise<CmdResult> {
    return this.command(id, { kind: 'setFeature', id, on }, on)
  }
  setSbFeature(id: string, accountId: string | null, on: boolean): Promise<CmdResult> {
    return this.command(sbKey(id, accountId), { kind: 'setSbFeature', id, accountId, on }, on)
  }
  setBotEnabled(botId: string, on: boolean): Promise<CmdResult> {
    return this.command(botKey(botId), { kind: 'setBotEnabled', botId, on }, on)
  }
  setSvmToggle(botId: string, guildId: string, key: LinkSvmToggle, on: boolean): Promise<CmdResult> {
    return this.command(svmKey(botId, guildId, key), { kind: 'setSvmToggle', botId, guildId, key, on }, on)
  }
  setSvmNumber(botId: string, guildId: string, key: LinkSvmNumber, value: number): Promise<CmdResult> {
    return this.command(svmNumKey(botId, guildId, key), { kind: 'setSvmNumber', botId, guildId, key, value })
  }
  setSvmMode(botId: string, guildId: string, value: 'invite' | 'all'): Promise<CmdResult> {
    return this.command(svmModeKey(botId, guildId), { kind: 'setSvmMode', botId, guildId, value })
  }
  setSvmPrefix(botId: string, guildId: string, value: string): Promise<CmdResult> {
    return this.command(svmPrefixKey(botId, guildId), { kind: 'setSvmPrefix', botId, guildId, value })
  }
  setSvmFocus(botId: string | null, guildId: string | null): Promise<CmdResult> {
    return this.command(svmFocusKey(guildId), { kind: 'setSvmFocus', botId, guildId })
  }
  setSvmChannel(botId: string, guildId: string, key: LinkSvmChannel | LinkSvmVoice, value: string | null): Promise<CmdResult> {
    return this.command(svmChKey(botId, guildId, key), { kind: 'setSvmChannel', botId, guildId, key, value })
  }
  setSvmChannelList(botId: string, guildId: string, key: LinkSvmChannelList, channelId: string, on: boolean): Promise<CmdResult> {
    return this.command(svmChListKey(botId, guildId, key, channelId), {
      kind: 'setSvmChannelList',
      botId,
      guildId,
      key,
      channelId,
      on
    })
  }
  setSvmRole(botId: string, guildId: string, key: LinkSvmRole, value: string | null): Promise<CmdResult> {
    return this.command(svmRoleKey(botId, guildId, key), { kind: 'setSvmRole', botId, guildId, key, value })
  }
  setSvmRoleList(botId: string, guildId: string, key: LinkSvmRoleList, roleId: string, on: boolean): Promise<CmdResult> {
    return this.command(svmRoleListKey(botId, guildId, key, roleId), {
      kind: 'setSvmRoleList',
      botId,
      guildId,
      key,
      roleId,
      on
    })
  }
  setSvmBadwords(botId: string, guildId: string, words: string[]): Promise<CmdResult> {
    return this.command(svmBadwordsKey(botId, guildId), { kind: 'setSvmBadwords', botId, guildId, words })
  }
  setSvmText(botId: string, guildId: string, key: LinkSvmText, value: string): Promise<CmdResult> {
    return this.command(svmTextKey(botId, guildId, key), { kind: 'setSvmText', botId, guildId, key, value })
  }
  svmRunCommand(botId: string, guildId: string, channelId: string, text: string): Promise<CmdResult> {
    return this.command(`svmrun:${botId}:${guildId}:${Date.now()}`, { kind: 'svmRunCommand', botId, guildId, channelId, text })
  }
  setTwPresence(
    botId: string,
    p: { status: LinkTwStatus; activityType: LinkTwActivity; activityText: string; activityUrl: string }
  ): Promise<CmdResult> {
    return this.command(twPresenceKey(botId), { kind: 'setTwPresence', botId, ...p })
  }
  setTwUsername(botId: string, name: string): Promise<CmdResult> {
    return this.command(twNameKey(botId), { kind: 'setTwUsername', botId, name })
  }
  setTwKeepOnline(on: boolean): Promise<CmdResult> {
    return this.command(twKeepKey(), { kind: 'setTwKeepOnline', on }, on)
  }
  setSbFocus(id: string | null, accountId: string | null): Promise<CmdResult> {
    return this.command(sbFocusKey(accountId), { kind: 'setSbFocus', id, accountId })
  }
  setSbListItem(id: string, accountId: string, key: string, op: 'add' | 'remove', item: string): Promise<CmdResult> {
    // Per-item, so a concurrent PC edit of the same list is not clobbered.
    return this.command(sbSetKey(id, accountId, key), { kind: 'setSbListItem', id, accountId, key, op, item })
  }

  setSbSetting(id: string, accountId: string, key: string, value: string | number | boolean | string[]): Promise<CmdResult> {
    return this.command(sbSetKey(id, accountId, key), { kind: 'setSbSetting', id, accountId, key, value })
  }
  schSave(job: LinkSchedDraft): Promise<CmdResult> {
    return this.command(`sch-save-${job.id ?? 'new'}-${Date.now()}`, { kind: 'schSave', job })
  }
  schToggle(id: string, on: boolean): Promise<CmdResult> {
    return this.command(`sch-toggle-${id}`, { kind: 'schToggle', id, on }, on)
  }
  schRemove(id: string): Promise<CmdResult> {
    return this.command(`sch-remove-${id}`, { kind: 'schRemove', id })
  }
  schRunNow(id: string): Promise<CmdResult> {
    return this.command(`sch-run-${id}`, { kind: 'schRunNow', id })
  }
  abInterval(accountId: string, taskId: string, minutes: number): Promise<CmdResult> {
    return this.command(`ab-int-${taskId}`, { kind: 'abInterval', accountId, taskId, minutes })
  }
  abToggle(accountId: string, taskId: string, on: boolean): Promise<CmdResult> {
    return this.command(`ab-tog-${taskId}`, { kind: 'abToggle', accountId, taskId, on }, on)
  }
  abRunNow(accountId: string, taskId: string): Promise<CmdResult> {
    return this.command(`ab-run-${taskId}`, { kind: 'abRunNow', accountId, taskId })
  }
  abRemove(accountId: string, taskId: string): Promise<CmdResult> {
    return this.command(`ab-rm-${taskId}`, { kind: 'abRemove', accountId, taskId })
  }

  private view(): LinkView {
    const snapshot = this.raw && {
      ...this.raw,
      features: this.raw.features.map((f) => {
        const o = this.overrides.get(f.id)
        return o ? { ...f, enabled: o.on } : f
      })
    }
    return {
      status: this.status,
      snapshot,
      networkError: this.networkError,
      lastSeenAt: this.lastSeenAt,
      busy: [...this.pending.values()].map((p) => p.key)
    }
  }
  private emit(): void {
    this.deps.onView(this.view())
  }

  /** Once a second: expire timed-out commands, and fall to offline if a ping went unanswered. */
  private onSweep(): void {
    const now = this.now()
    let changed = false
    for (const [id, p] of this.pending) {
      if (now < p.deadline) continue
      this.overrides.delete(p.key)
      this.settle(id, p, { ok: false, error: 'timeout' })
      changed = true
    }
    // Connecting too long with no answer: show offline.
    if (this.status === 'connecting' && now - this.pingAt > LINK_STALE_AFTER_MS) {
      this.status = 'offline'
      changed = true
    }
    // Self-heal: while not online, re-probe on a cadence so a transient slow start
    // or a PC that was briefly unreachable reconnects on its own, with no manual
    // pull-to-refresh. (The sweep is stopped while the app is backgrounded.)
    if (this.running && this.status !== 'online' && now - this.pingAt > RETRY_PROBE_MS) {
      this.status = 'connecting'
      this.pingAt = now
      void this.sendPing()
      changed = true
    }
    this.sweepChunks(now)
    if (changed) this.emit()
  }

  private sweepChunks(now: number): void {
    for (const [mid, agg] of this.chunks) if (now - agg.at > CHUNK_TTL_MS) this.chunks.delete(mid)
  }

  /** A raw message from the host->phone topic: decrypt, replay-check, reassemble, route. */
  private async onMessage(body: string): Promise<void> {
    if (!this.key) return
    let env: LinkEnvelope
    try {
      env = JSON.parse(body) as LinkEnvelope
    } catch {
      return
    }
    if (!env || env.from !== 'host' || env.v !== LINK_PROTOCOL_VERSION) return
    if (typeof env.seq !== 'number' || !Number.isSafeInteger(env.seq)) return
    let part: string
    try {
      part = await open(this.key, env) // verifies key + AAD (binds seq/mid/part/parts)
    } catch {
      return // not from our PC, or altered
    }
    if (!(env.seq > this.c.hostSeq)) return // stale / replayed / rolled back
    this.c.hostSeq = env.seq
    // A valid host message proves connectivity: clear any stale network-error.
    this.networkError = false
    void this.deps.saveCounters({ ...this.c })
    const now = this.now()
    if (env.mid && typeof env.part === 'number' && typeof env.parts === 'number') {
      if (env.parts < 1 || env.parts > CHUNK_MAX_PARTS) return
      if (env.part < 0 || env.part >= env.parts) return
      this.sweepChunks(now)
      let agg = this.chunks.get(env.mid)
      if (!agg) {
        agg = { parts: env.parts, got: new Map(), at: now }
        this.chunks.set(env.mid, agg)
      }
      if (agg.parts !== env.parts) return
      agg.at = now
      agg.got.set(env.part, part)
      if (agg.got.size < agg.parts) return
      let full = ''
      for (let i = 0; i < agg.parts; i++) full += agg.got.get(i) ?? ''
      this.chunks.delete(env.mid)
      part = full
    }
    let m: LinkMessage
    try {
      m = JSON.parse(part) as LinkMessage
    } catch {
      return
    }
    this.route(m, env.seq)
    this.emit()
  }

  private route(m: LinkMessage, seq: number): void {
    if (m.t === 'state') {
      this.raw = m.snapshot
      this.status = 'online'
      this.lastSeenAt = this.now()
      for (const [id, o] of this.overrides) if (seq > o.afterSeq) this.overrides.delete(id)
    } else if (m.t === 'acks') {
      for (const a of m.items) {
        const p = this.pending.get(a.id)
        if (!p) continue
        if (a.ok) {
          const o = this.overrides.get(p.key)
          if (o) o.afterSeq = seq
        } else this.overrides.delete(p.key)
        this.settle(a.id, p, a.ok ? { ok: true } : { ok: false, error: 'refused', detail: a.error })
      }
    }
  }

  private settle(id: string, p: Pending, r: CmdResult): void {
    this.pending.delete(id)
    p.done(r)
  }

  /**
   * Send a command and await its ack. `optimistic` (for a boolean switch) shows
   * the new state right away until a newer snapshot lands; a numeric/text setting
   * omits it and reconciles from the next snapshot instead.
   */
  private async command(key: string, cmd: LinkCommand, optimistic?: boolean): Promise<CmdResult> {
    if (!this.running || [...this.pending.values()].some((p) => p.key === key)) return { ok: false, error: 'network' }
    const id = crypto.randomUUID()
    const p: Pending = { key, deadline: this.now() + ACK_TIMEOUT_MS, done: () => {} }
    const result = new Promise<CmdResult>((res) => (p.done = res))
    this.pending.set(id, p)
    if (optimistic !== undefined) this.overrides.set(key, { on: optimistic, afterSeq: Infinity })
    this.emit()
    try {
      await this.publishMsg(this.topics.toHost, { t: 'cmd', id, cmd, at: this.now() })
    } catch {
      if (this.pending.delete(id)) {
        this.overrides.delete(key)
        p.done({ ok: false, error: 'network' })
      }
    }
    const r = await result
    this.emit()
    return r
  }

  private sendHello(): Promise<void> {
    return this.publishMsg(this.topics.toHost, {
      t: 'hello',
      role: 'remote',
      device: this.deps.device ?? 'android',
      at: this.now()
    }).catch(() => {})
  }
  private sendPing(): Promise<void> {
    return this.publishMsg(this.topics.toHost, { t: 'ping', at: this.now() }).catch(() => {})
  }

  /** Encrypt a LinkMessage and PUBLISH it, chunking if larger than one relay message. One at a time (the host drops out-of-order seq). */
  private publishMsg(topic: string, msg: LinkMessage): Promise<void> {
    const job = this.sendChain.then(async () => {
      if (!this.key) throw new Error('no key')
      const parts = splitPlain(JSON.stringify(msg), LINK_PART_BYTES)
      const mid = parts.length > 1 ? crypto.randomUUID() : undefined
      for (let i = 0; i < parts.length; i++) {
        const seq = this.c.outSeq++
        // Saved before sending: a seq must never be reused, even after a crash.
        await this.deps.saveCounters({ ...this.c })
        const head = mid
          ? { v: LINK_PROTOCOL_VERSION, from: 'remote' as const, seq, mid, part: i, parts: parts.length }
          : { v: LINK_PROTOCOL_VERSION, from: 'remote' as const, seq }
        const env = await seal(this.key, parts[i], head)
        await this.deps.transport.publish(topic, JSON.stringify(env))
      }
      this.networkError = false
    })
    this.sendChain = job.catch(() => {
      this.networkError = true
      this.emit()
    })
    return job
  }
}
