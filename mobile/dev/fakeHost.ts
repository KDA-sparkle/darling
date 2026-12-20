// A fake ntfy relay plus a fake PC, for tests and for the dev server. The PC
// side uses the REAL desktop crypto, so a mismatch between the two ends shows up
// here. It implements the client's Transport interface directly: the client
// publishes to the phone->host topic (the PC reacts), and the PC pushes to the
// host->phone topic (the client's subscription receives it).
import {
  LINK_ACK_KEEP,
  LINK_PART_BYTES,
  LINK_PROTOCOL_VERSION,
  LINK_MSG_MAX_BYTES,
  linkTopics,
  type LinkAck,
  type LinkEnvelope,
  type LinkMessage,
  type LinkPairing,
  type LinkSnapshot
} from '@shared/link'
import { newKey, open, seal } from '../../src/main/modules/link/crypto'
import { splitPlain, type Subscription, type Transport } from '../src/link/client'

export class FakeHost {
  readonly pairing: LinkPairing = {
    v: LINK_PROTOCOL_VERSION,
    relay: 'https://ntfy.test',
    topic: 'FakeTopicForTests_0123456789abcdefABCDEF-xyz',
    key: newKey()
  }
  private readonly topics = linkTopics(this.pairing)
  readonly seen: LinkMessage[] = []
  on = true
  refuse: string | null = null
  failPublish = false
  chunksSent = 0
  snapshot: LinkSnapshot = {
    hostOnline: true,
    bots: [
      { id: '1', label: 'Gardien', link: 'live', guildCount: 12, enabled: true },
      { id: '2', label: 'Accueil', link: 'offline', guildCount: 0, enabled: false }
    ],
    features: [
      { id: 'greeter', nameKey: 'mod.greeter.name', enabled: true, link: 'live' },
      { id: 'tickets', nameKey: 'mod.tickets.name', enabled: false, link: 'offline' },
      { id: 'twitch', nameKey: 'mod.twitch.name', enabled: true, link: 'error' },
      { id: 'servermod', nameKey: 'mod.servermod.name', enabled: false, link: 'offline' }
    ]
  }
  private seq = 1
  get lastSeq(): number {
    return this.seq - 1
  }
  private lastRemote = 0
  private readonly acks: LinkAck[] = []
  private readonly chunks = new Map<string, string[]>()
  private sub: ((body: string) => void) | null = null

  get payload(): string {
    return Buffer.from(JSON.stringify(this.pairing)).toString('base64')
  }

  /** The transport the phone client runs on. */
  readonly transport: Transport = {
    publish: async (topic, body) => {
      if (this.failPublish) throw new Error('network')
      if (topic === this.topics.toHost && this.on) this.receive(body)
    },
    subscribe: (topic, onMessage, onStatus): Subscription => {
      // The relay is always reachable; the PC being "off" only stops publishes.
      if (topic === this.topics.toPhone) this.sub = onMessage
      onStatus('live')
      return {
        stop: () => {
          if (this.sub === onMessage) this.sub = null
        }
      }
    }
  }

  /** Publish a message to the phone, chunking when larger than one relay message. */
  private toPhone(m: LinkMessage): void {
    const parts = splitPlain(JSON.stringify(m), LINK_PART_BYTES)
    const mid = parts.length > 1 ? 'mid-' + this.seq : undefined
    if (mid) this.chunksSent++
    for (let i = 0; i < parts.length; i++) {
      const head = mid
        ? { v: LINK_PROTOCOL_VERSION, from: 'host' as const, seq: this.seq++, mid, part: i, parts: parts.length }
        : { v: LINK_PROTOCOL_VERSION, from: 'host' as const, seq: this.seq++ }
      const env = seal(this.pairing.key, parts[i], head)
      const body = JSON.stringify(env)
      if (body.length > LINK_MSG_MAX_BYTES) throw new Error(`fakeHost: message too large (${body.length})`)
      this.sub?.(body)
    }
  }

  /** The PC pushes current state (on hello/ping, on change, and right after a command). */
  publish(): void {
    if (this.on) this.toPhone({ t: 'state', snapshot: this.snapshot, at: Date.now() })
  }

  /** Test helper: seal a message at a chosen seq (to forge or replay). */
  craft(seq: number, m: LinkMessage): string {
    return JSON.stringify(seal(this.pairing.key, JSON.stringify(m), { v: LINK_PROTOCOL_VERSION, from: 'host', seq }))
  }
  /** Test helper: push a raw body straight to the phone subscription. */
  deliver(body: string): void {
    this.sub?.(body)
  }

  /** Same order of checks as the desktop listener. */
  private receive(content: string): void {
    let env: LinkEnvelope
    try {
      env = JSON.parse(content) as LinkEnvelope
    } catch {
      return
    }
    if (env.from !== 'remote' || env.v !== LINK_PROTOCOL_VERSION) return
    let part: string
    try {
      part = open(this.pairing.key, env)
    } catch {
      return
    }
    if (!(env.seq > this.lastRemote)) return
    this.lastRemote = env.seq
    if (env.mid !== undefined) {
      const got = this.chunks.get(env.mid) ?? []
      got[env.part!] = part
      this.chunks.set(env.mid, got)
      if (got.filter((x) => x !== undefined).length < env.parts!) return
      part = got.join('')
      this.chunks.delete(env.mid)
    }
    let m: LinkMessage
    try {
      m = JSON.parse(part) as LinkMessage
    } catch {
      return
    }
    this.seen.push(m)
    if (m.t === 'cmd') {
      const cmd = m.cmd
      if (!this.refuse && cmd.kind === 'setFeature')
        this.snapshot = {
          ...this.snapshot,
          features: this.snapshot.features.map((f) =>
            f.id === cmd.id ? { ...f, enabled: cmd.on, link: cmd.on ? 'live' : 'offline' } : f
          )
        }
      this.acks.push({ id: m.id, ok: !this.refuse, error: this.refuse ?? undefined, at: Date.now() })
      this.toPhone({ t: 'acks', items: this.acks.slice(-LINK_ACK_KEEP), at: Date.now() })
    }
    this.publish()
  }
}
