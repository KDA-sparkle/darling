// Contract for Webhook Studio, a saved library of named Discord webhooks, with
// quick sends (message + per-send username/avatar override, optional simple
// embed, or raw JSON) and a send log. Fully local: the only network action is an
// explicit, user-triggered POST to a webhook URL the user pasted. No token.

export interface WhHook {
  id: string
  name: string
  url: string
  createdAt: number
}

export interface WhEmbed {
  title: string
  description: string
  color: number // 0xRRGGBB
}

export interface WhMessage {
  content: string
  username: string
  avatarUrl: string
  embed: WhEmbed | null
  /** When set, this raw JSON body is sent verbatim (advanced mode). */
  raw: string | null
}

export interface WhLogEntry {
  id: string
  hookId: string
  hookName: string
  ok: boolean
  status: number | null
  error: string | null
  snippet: string
  at: number
}

export interface WhState {
  hooks: WhHook[]
  log: WhLogEntry[]
}

export const WH = {
  getState: 'wh:getState',
  save: 'wh:save',
  remove: 'wh:remove',
  send: 'wh:send',
  test: 'wh:test',
  deleteUrl: 'wh:deleteUrl',
  clearLog: 'wh:clearLog',
  event: 'wh:event'
} as const

export interface WhApi {
  getState(): Promise<WhState>
  /** Create (id null/omitted) or edit (id set) a saved webhook. */
  save(name: string, url: string, id?: string | null): Promise<WhState>
  remove(id: string): Promise<WhState>
  send(hookId: string, msg: WhMessage): Promise<{ ok: boolean; error?: string }>
  test(hookId: string): Promise<{ ok: boolean; error?: string }>
  /** Permanently delete a Discord webhook from its full URL (DELETE on the url). */
  deleteByUrl(url: string): Promise<{ ok: boolean; status?: number; error?: string }>
  clearLog(): Promise<WhState>
  onEvent(cb: (s: WhState) => void): () => void
}

export const WH_DEFAULT_COLOR = 0x8b5cf6

export function emptyMessage(): WhMessage {
  return { content: '', username: '', avatarUrl: '', embed: null, raw: null }
}

export const WEBHOOK_RE = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/

/** Build the JSON body Discord expects from an editor message. */
export function toWebhookBody(msg: WhMessage): Record<string, unknown> {
  if (msg.raw && msg.raw.trim()) {
    return JSON.parse(msg.raw) as Record<string, unknown>
  }
  const body: Record<string, unknown> = {}
  if (msg.content.trim()) body.content = msg.content
  if (msg.username.trim()) body.username = msg.username
  if (msg.avatarUrl.trim()) body.avatar_url = msg.avatarUrl
  if (msg.embed && (msg.embed.title.trim() || msg.embed.description.trim())) {
    const embed: Record<string, unknown> = { color: msg.embed.color }
    if (msg.embed.title.trim()) embed.title = msg.embed.title
    if (msg.embed.description.trim()) embed.description = msg.embed.description
    body.embeds = [embed]
  }
  return body
}

/** Hide the token part of a webhook URL for display. */
export function maskUrl(url: string): string {
  const m = url.match(/^(https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+)\/(.+)$/)
  if (!m) return url
  return `${m[1]}/${'•'.repeat(Math.min(10, m[2].length))}`
}
