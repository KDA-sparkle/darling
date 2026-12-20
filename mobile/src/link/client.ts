// The phone side of the link: polls the host's state, sends commands, matches acks.
//
// Liveness is "time since the last NEW seq", never a comparison of clocks. A
// state whose seq was already seen in a previous session is shown but does not
// count as proof that the PC is on.
import {
  LINK_MAX_CT_CHARS,
  LINK_PROTOCOL_VERSION,
  LINK_STALE_AFTER_MS,
  type LinkCommand,
  type LinkEnvelope,
  type LinkMessage,
  type LinkPairing,
  type LinkSnapshot
} from '@shared/link'
import { importKey, open, seal } from './crypto'
import { GoneError, RateLimitError, Relay, type Http } from './relay'

export interface Counters {
  /** next seq this phone will use */
  outSeq: number
  /** highest seq accepted from each of the host's two messages */
  stateSeq: number
  ackSeq: number
}
/**
 * outSeq starts at the current time, not 1: after a reinstall the phone has lost
 * its counter, and the PC refuses anything it has already gone past.
 */
export const newCounters = (): Counters => ({ outSeq: Date.now(), stateSeq: 0, ackSeq: 0 })

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'revoked'
export type CmdError = 'timeout' | 'network' | 'refused'

export interface LinkView {
  status: LinkStatus
  snapshot: LinkSnapshot | null
  /** Last poll failed because of the phone's own connection. */
  networkError: boolean
  /** Local time of the last new seq. */
  lastSeenAt: number | null
  /** Feature ids with a command in flight. */
  busy: string[]
}

export interface ClientDeps {
  http: Http
  counters: Counters
  saveCounters: (c: Counters) => Promise<void>
  onView: (v: LinkView) => void
  now?: () => number
  device?: string
}

export const POLL_MS = 4000
export const POLL_BUSY_MS = 1500
export const ACK_TIMEOUT_MS = 20000
/** Envelope overhead (iv, seq, chunk fields) plus base64 and the tag, kept well under the Discord limit. */
const PART_BYTES = 1000

interface Pending {
  key: string
  messageIds: string[]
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

export class LinkClient {
  private readonly relay: Relay
  private readonly now: () => number
  private key: CryptoKey | null = null
  private c: Counters
  private running = false
  private gen = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private polling = false
  private sendChain: Promise<unknown> = Promise.resolve()
  private readonly pending = new Map<string, Pending>()
  /** Value to show for a feature until a state newer than its ack arrives. */
  private readonly overrides = new Map<string, { on: boolean; afterSeq: number }>()
  private raw: LinkSnapshot | null = null
  private status: LinkStatus = 'connecting'
  private networkError = false
  private lastSeenAt: number | null = null
  private aliveSince = 0

  constructor(
    private readonly pairing: LinkPairing,
    private readonly deps: ClientDeps
  ) {
    this.relay = new Relay(pairing, deps.http)
    this.now = deps.now ?? Date.now
    this.c = { ...deps.counters }
  }

  /** Start, or restart after the app was in the background. */
  async resume(): Promise<void> {
    if (this.running || this.status === 'revoked') return
    this.running = true
    const gen = ++this.gen
    this.status = 'connecting'
    this.aliveSince = this.now()
    this.emit()
    this.key ??= await importKey(this.pairing.key)
    if (gen !== this.gen) return
    // Ask for a fresh state right away instead of waiting for the next heartbeat.
    void this.sendHello()
    await this.tick(gen)
  }

  pause(): void {
    this.running = false
    this.gen++
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** Pull to refresh. */
  async refresh(): Promise<void> {
    if (!this.running) return
    await this.poll()
  }

  setFeature(id: string, on: boolean): Promise<CmdResult> {
    return this.command(id, { kind: 'setFeature', id, on })
  }

  setSbFeature(id: string, accountId: string | null, on: boolean): Promise<CmdResult> {
    return this.command(sbKey(id, accountId), { kind: 'setSbFeature', id, accountId, on })
  }

  setBotEnabled(botId: string, on: boolean): Promise<CmdResult> {
    return this.command(botKey(botId), { kind: 'setBotEnabled', botId, on })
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

  private async tick(gen: number): Promise<void> {
    let wait = this.pending.size > 0 ? POLL_BUSY_MS : POLL_MS
    const limited = await this.poll()
    if (limited) wait = Math.max(wait, limited)
    if (gen !== this.gen || !this.running) return
    this.timer = setTimeout(() => void this.tick(gen), wait)
  }

  /** Returns a wait in ms when Discord asked to slow down. */
  private async poll(): Promise<number> {
    if (this.polling || !this.key) return 0
    this.polling = true
    const gen = this.gen
    let wait = 0
    try {
      if (this.pending.size > 0) await this.readAcks()
      await this.readState()
      this.networkError = false
    } catch (e) {
      if (e instanceof GoneError) this.revoke()
      else if (e instanceof RateLimitError) wait = e.waitMs
      else this.networkError = true
    } finally {
      this.polling = false
    }
    // paused (app in background) while this request was in flight
    if (gen !== this.gen) return 0
    this.expire()
    if (this.status !== 'revoked' && this.now() - this.aliveSince > LINK_STALE_AFTER_MS) this.status = 'offline'
    this.emit()
    return wait
  }

  private async decode(env: LinkEnvelope | null): Promise<LinkMessage | null> {
    if (!env || env.v !== LINK_PROTOCOL_VERSION || env.from !== 'host' || !this.key) return null
    try {
      return JSON.parse(await open(this.key, env)) as LinkMessage
    } catch {
      return null // not from our PC, or altered
    }
  }

  private async readState(): Promise<void> {
    const env = await this.relay.read(this.relay.stateId)
    // Older than what we know: a rollback, never show it.
    if (!env || env.seq < this.c.stateSeq) return
    const fresh = env.seq > this.c.stateSeq
    if (!fresh && this.raw) return
    const m = await this.decode(env)
    if (m?.t !== 'state') return
    this.raw = m.snapshot
    if (!fresh) return
    this.c.stateSeq = env.seq
    this.status = 'online'
    this.aliveSince = this.lastSeenAt = this.now()
    for (const [id, o] of this.overrides) if (env.seq > o.afterSeq) this.overrides.delete(id)
    await this.deps.saveCounters({ ...this.c })
  }

  private async readAcks(): Promise<void> {
    const env = await this.relay.read(this.relay.ackId)
    if (!env || env.seq <= this.c.ackSeq) return
    const m = await this.decode(env)
    if (m?.t !== 'acks') return
    this.c.ackSeq = env.seq
    for (const a of m.items) {
      const p = this.pending.get(a.id)
      if (!p) continue
      if (a.ok) {
        const o = this.overrides.get(p.key)
        if (o) o.afterSeq = env.seq
      } else this.overrides.delete(p.key)
      this.settle(a.id, p, a.ok ? { ok: true } : { ok: false, error: 'refused', detail: a.error })
    }
    await this.deps.saveCounters({ ...this.c })
  }

  private settle(id: string, p: Pending, r: CmdResult): void {
    this.pending.delete(id)
    for (const mid of p.messageIds) void this.relay.remove(mid).catch(() => {})
    p.done(r)
  }

  private expire(): void {
    for (const [id, p] of this.pending) {
      if (this.now() < p.deadline) continue
      this.overrides.delete(p.key)
      this.settle(id, p, { ok: false, error: 'timeout' })
    }
  }

  private revoke(): void {
    this.status = 'revoked'
    this.pause()
    this.overrides.clear()
    for (const [id, p] of this.pending) {
      this.pending.delete(id)
      p.done({ ok: false, error: 'network' })
    }
    this.emit()
  }

  private async command(key: string, cmd: LinkCommand & { on: boolean }): Promise<CmdResult> {
    if (this.status !== 'online' || [...this.pending.values()].some((p) => p.key === key))
      return { ok: false, error: 'network' }
    const id = crypto.randomUUID()
    const p: Pending = { key, messageIds: [], deadline: this.now() + ACK_TIMEOUT_MS, done: () => {} }
    const result = new Promise<CmdResult>((res) => (p.done = res))
    this.pending.set(id, p)
    this.overrides.set(key, { on: cmd.on, afterSeq: Infinity })
    this.emit()
    try {
      const ids = await this.send({ t: 'cmd', id, cmd, at: this.now() })
      // The ack may have come back first; the messages still have to go.
      if (this.pending.has(id)) p.messageIds = ids
      else for (const mid of ids) void this.relay.remove(mid).catch(() => {})
      this.pollSoon()
    } catch (e) {
      if (e instanceof GoneError) this.revoke()
      else if (this.pending.delete(id)) {
        this.overrides.delete(key)
        p.done({ ok: false, error: 'network' })
      }
    }
    const r = await result
    this.emit()
    return r
  }

  /** The PC answers within a second or two: look again soon instead of at the next regular poll. */
  private pollSoon(): void {
    if (!this.running || !this.timer) return
    clearTimeout(this.timer)
    const gen = this.gen
    this.timer = setTimeout(() => void this.tick(gen), POLL_BUSY_MS)
  }

  private async sendHello(): Promise<void> {
    try {
      const ids = await this.send({ t: 'hello', role: 'remote', device: this.deps.device ?? 'android', at: this.now() })
      this.pollSoon()
      setTimeout(() => ids.forEach((m) => void this.relay.remove(m).catch(() => {})), 10000)
    } catch {
      /* the poll reports connection problems */
    }
  }

  /** One message at a time: the host drops any seq that arrives out of order. */
  private send(msg: LinkMessage): Promise<string[]> {
    const job = this.sendChain.then(async () => {
      if (!this.key) throw new Error('no key')
      const json = JSON.stringify(msg)
      const parts = splitPlain(json)
      const mid = parts.length > 1 ? crypto.randomUUID() : undefined
      const ids: string[] = []
      for (let i = 0; i < parts.length; i++) {
        const seq = this.c.outSeq++
        // Saved before sending: a seq must never be reused, even after a crash.
        await this.deps.saveCounters({ ...this.c })
        const head = { v: LINK_PROTOCOL_VERSION, from: 'remote' as const, seq }
        const env = await seal(this.key, parts[i], mid ? { ...head, mid, part: i, parts: parts.length } : head)
        if (env.ct.length > LINK_MAX_CT_CHARS) throw new Error('part too large')
        ids.push(await this.relay.post(env))
      }
      return ids
    })
    this.sendChain = job.catch(() => {})
    return job
  }
}
