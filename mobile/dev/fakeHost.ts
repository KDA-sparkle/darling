// A fake Discord relay plus a fake PC, for tests and for the dev server. The PC
// side uses the REAL desktop crypto, so a mismatch between the two ends shows up here.
import {
  LINK_ACK_KEEP,
  LINK_MAX_CT_CHARS,
  type LinkAck,
  type LinkEnvelope,
  type LinkMessage,
  type LinkPairing,
  type LinkSnapshot
} from '@shared/link'
import { newKey, open, seal } from '../../src/main/modules/link/crypto'
import type { Http } from '../src/link/relay'

const PREFIX = '/api/v10/webhooks/'

export class FakeHost {
  readonly pairing: LinkPairing = {
    v: 1,
    channelId: '100000000000000001',
    webhookId: '100000000000000002',
    webhookToken: 'fake-webhook-token_for-tests-0123456789',
    stateMessageId: '100000000000000003',
    ackMessageId: '100000000000000004',
    key: newKey()
  }
  readonly messages = new Map<string, { content: string; file?: string }>([
    [this.pairing.stateMessageId, { content: '{}' }],
    [this.pairing.ackMessageId, { content: '{}' }]
  ])
  readonly seen: LinkMessage[] = []
  on = true
  refuse: string | null = null
  revoked = false
  rateLimited = false
  attachments = 0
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
  /** seq of the last envelope written */
  get lastSeq(): number {
    return this.seq - 1
  }
  private lastRemote = 0
  private nextId = 200000000000000000n
  private readonly acks: LinkAck[] = []
  private readonly chunks = new Map<string, string[]>()

  get payload(): string {
    return Buffer.from(JSON.stringify(this.pairing)).toString('base64')
  }

  private write(id: string, m: LinkMessage): void {
    const json = JSON.stringify(seal(this.pairing.key, JSON.stringify(m), { v: 1, from: 'host', seq: this.seq++ }))
    if (json.length <= LINK_MAX_CT_CHARS) this.messages.set(id, { content: json })
    else {
      this.attachments++
      this.messages.set(id, { content: '', file: json })
    }
  }
  publish(): void {
    if (this.on) this.write(this.pairing.stateMessageId, { t: 'state', snapshot: this.snapshot, at: Date.now() })
  }

  /** Same order of checks as the desktop listener. */
  private receive(content: string): void {
    const env = JSON.parse(content) as LinkEnvelope
    if (env.from !== 'remote') return
    let part = open(this.pairing.key, env)
    if (!(env.seq > this.lastRemote)) return
    this.lastRemote = env.seq
    if (env.mid !== undefined) {
      const got = this.chunks.get(env.mid) ?? []
      got[env.part!] = part
      this.chunks.set(env.mid, got)
      if (Object.keys(got).length < env.parts!) return
      part = got.join('')
    }
    const m = JSON.parse(part) as LinkMessage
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
      this.write(this.pairing.ackMessageId, { t: 'acks', items: this.acks.slice(-LINK_ACK_KEEP), at: Date.now() })
    }
    this.publish()
  }

  readonly http: Http = async (method, url, body) => {
    const u = new URL(url, 'https://discord.com')
    if (u.hostname === 'cdn.discordapp.com') return { status: 200, text: this.messages.get(u.pathname.split('/')[1])?.file ?? '' }
    if (this.rateLimited) return { status: 429, text: '{"retry_after":7}' }
    const base = `${PREFIX}${this.pairing.webhookId}/${this.pairing.webhookToken}`
    if (this.revoked || !u.pathname.startsWith(base)) return { status: 404, text: '{"code":10015}' }
    const id = u.pathname.slice(base.length).replace('/messages/', '')
    if (method === 'POST') {
      const content = (body as { content: string }).content
      if (content.length > 2000) return { status: 400, text: '{}' }
      const newId = String(this.nextId++)
      this.messages.set(newId, { content })
      if (this.on) this.receive(content)
      return { status: 200, text: JSON.stringify({ id: newId }) }
    }
    const m = this.messages.get(id)
    if (!m) return { status: 404, text: '{"code":10008}' }
    if (method === 'DELETE') {
      this.messages.delete(id)
      return { status: 204, text: '' }
    }
    const attachments = m.file === undefined ? [] : [{ url: `https://cdn.discordapp.com/${id}/e.json` }]
    return { status: 200, text: JSON.stringify({ id, content: m.content, attachments }) }
  }
}
