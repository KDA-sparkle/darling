// Discord-webhook transport for the PC <-> phone link.
//
// Uses ONLY the relay webhook id + token (never the bot token): the host writes
// state by editing two fixed messages, and reads nothing here (the phone polls).
// A LinkEnvelope travels inline in the message content when small, or as a
// single attachment when it exceeds LINK_MAX_CT_CHARS (so host->phone is never
// chunked, since the phone only reads the one fixed message id).
//
// Webhook CREATION and DELETION need the bot token and live in pairing.ts; this
// file only needs the webhook credentials already in the LinkPairing.

import { LINK_MAX_CT_CHARS, type LinkEnvelope, type LinkPairing } from '@shared/link'

const API = 'https://discord.com/api/v10'

/** fetch with a small, bounded 429 (rate-limit) retry. */
async function req(url: string, init: RequestInit, tries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, init)
    if (res.status !== 429 || i >= tries) return res
    let waitMs = 1000
    try {
      const body = (await res.clone().json()) as { retry_after?: number }
      if (typeof body.retry_after === 'number') waitMs = Math.ceil(body.retry_after * 1000)
    } catch {
      /* keep default */
    }
    await new Promise((r) => setTimeout(r, Math.min(waitMs, 5000)))
  }
}

const base = (p: LinkPairing): string => `${API}/webhooks/${p.webhookId}/${p.webhookToken}`

/** Serialize an envelope and decide inline content vs attachment by size. */
function body(env: LinkEnvelope): { content: string } | { form: FormData } {
  const json = JSON.stringify(env)
  if (json.length <= LINK_MAX_CT_CHARS) return { content: json }
  const form = new FormData()
  form.append('payload_json', JSON.stringify({ content: '', attachments: [{ id: 0, filename: 'e.json' }] }))
  form.append('files[0]', new Blob([json], { type: 'application/json' }), 'e.json')
  return { form }
}

/** Edit one of the fixed messages (state or ack) in place with a new envelope. */
export async function writeFixed(p: LinkPairing, messageId: string, env: LinkEnvelope): Promise<void> {
  const b = body(env)
  const url = `${base(p)}/messages/${messageId}`
  const res =
    'content' in b
      ? await req(url, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ content: b.content, attachments: [] })
        })
      : await req(url, { method: 'PATCH', body: b.form })
  if (!res.ok) throw new Error(`link: writeFixed ${res.status}`)
}

/** Post a brand-new message through the webhook, returning its id (used once at pairing to mint the fixed messages). */
export async function postMessage(p: LinkPairing, content: string): Promise<string> {
  const res = await req(`${base(p)}?wait=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content })
  })
  if (!res.ok) throw new Error(`link: postMessage ${res.status}`)
  const msg = (await res.json()) as { id: string }
  return msg.id
}

/** Delete the relay webhook (on unpair). Idempotent: a 404 is treated as success. */
export async function deleteWebhook(p: LinkPairing): Promise<void> {
  const res = await req(base(p), { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw new Error(`link: deleteWebhook ${res.status}`)
}

/**
 * Read one fixed message back by id (the same call the phone makes). Returns the
 * envelope from the attachment when present, else from the content. Exposed for
 * the host's own self-check right after pairing.
 */
export async function readFixed(p: LinkPairing, messageId: string): Promise<LinkEnvelope | null> {
  const res = await req(`${base(p)}/messages/${messageId}`, { method: 'GET' })
  if (!res.ok) return null
  const msg = (await res.json()) as { content: string; attachments: { url: string }[] }
  try {
    if (msg.attachments && msg.attachments.length > 0) {
      const a = await fetch(msg.attachments[0].url)
      if (!a.ok) return null
      return JSON.parse(await a.text()) as LinkEnvelope
    }
    if (msg.content) return JSON.parse(msg.content) as LinkEnvelope
  } catch {
    return null
  }
  return null
}
