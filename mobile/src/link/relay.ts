// Discord-webhook transport, phone side. It only ever uses the relay webhook.
import type { LinkEnvelope, LinkPairing } from '@shared/link'

export interface HttpRes {
  status: number
  text: string
}
export type Http = (method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown) => Promise<HttpRes>

/** The webhook no longer exists: the PC was unpaired. */
export class GoneError extends Error {}
export class RateLimitError extends Error {
  constructor(readonly waitMs: number) {
    super('rate limited')
  }
}

const API = 'https://discord.com/api/v10'
const ATTACHMENT_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net'])

export class Relay {
  private readonly base: string
  constructor(
    private readonly p: LinkPairing,
    private readonly http: Http
  ) {
    this.base = `${API}/webhooks/${p.webhookId}/${p.webhookToken}`
  }

  private async call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<HttpRes> {
    const r = await this.http(method, this.base + path, body)
    if (r.status === 429) {
      let s = 2
      try {
        s = Number((JSON.parse(r.text) as { retry_after?: number }).retry_after) || 2
      } catch {
        /* default */
      }
      throw new RateLimitError(Math.min(Math.max(s, 0.5), 120) * 1000)
    }
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new GoneError(`relay ${r.status}`)
    if (r.status < 200 || r.status >= 300) throw new Error(`relay ${r.status}`)
    return r
  }

  /** Read one fixed message; null when the host has not written an envelope in it yet. */
  async read(messageId: string): Promise<LinkEnvelope | null> {
    const r = await this.call('GET', `/messages/${messageId}`)
    const msg = JSON.parse(r.text) as { content?: string; attachments?: { url: string }[] }
    let json = msg.content ?? ''
    const att = msg.attachments?.[0]
    if (att) {
      const u = new URL(att.url)
      if (u.protocol !== 'https:' || !ATTACHMENT_HOSTS.has(u.hostname)) throw new Error('unexpected attachment host')
      const a = await this.http('GET', att.url)
      if (a.status !== 200) throw new Error(`attachment ${a.status}`)
      json = a.text
    }
    if (!json) return null
    const env = JSON.parse(json) as Partial<LinkEnvelope>
    if (typeof env.ct !== 'string' || typeof env.iv !== 'string' || !Number.isSafeInteger(env.seq)) return null
    return env as LinkEnvelope
  }

  /** Post one envelope and return its message id, so it can be cleaned up later. */
  async post(env: LinkEnvelope): Promise<string> {
    const r = await this.call('POST', '?wait=true', { content: JSON.stringify(env), allowed_mentions: { parse: [] } })
    return (JSON.parse(r.text) as { id: string }).id
  }

  remove(messageId: string): Promise<unknown> {
    return this.call('DELETE', `/messages/${messageId}`)
  }

  get stateId(): string {
    return this.p.stateMessageId
  }
  get ackId(): string {
    return this.p.ackMessageId
  }
}
