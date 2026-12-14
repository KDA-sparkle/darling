// Pairing for the PC <-> phone link.
//
// This is the ONLY place that touches the bot token: it reveals it from the
// vault just long enough to create the relay webhook, then never uses it again
// (all later traffic goes through the webhook credentials). The token is NOT
// put in the pairing payload and never leaves the PC.
//
// A pairing payload is base64(JSON(LinkPairing)): the QR encodes it, and the
// typed fallback is that same string pasted whole (a short code cannot carry
// the 256-bit key without becoming guessable offline).

import { LINK_PROTOCOL_VERSION, type LinkPairing } from '@shared/link'
import { revealBot } from '../../bots/vault'
import { newKey } from './crypto'
import { postMessage, deleteWebhook } from './transport'
import { getPairing, setPairing, setBotId, clearPairing } from './store'

const API = 'https://discord.com/api/v10'

interface CreatedWebhook {
  id: string
  token: string
}

/** Create the relay webhook in a channel using the bot token (bot needs Manage Webhooks there). */
async function createWebhook(botToken: string, channelId: string): Promise<CreatedWebhook> {
  const res = await fetch(`${API}/channels/${channelId}/webhooks`, {
    method: 'POST',
    headers: { authorization: `Bot ${botToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Darling Link' })
  })
  if (!res.ok) throw new Error(`link: createWebhook ${res.status}`)
  const w = (await res.json()) as { id: string; token?: string }
  if (!w.token) throw new Error('link: webhook returned no token')
  return { id: w.id, token: w.token }
}

export interface PairResult {
  /** base64(JSON(LinkPairing)) for the QR and the pasted fallback */
  payload: string
  pairing: LinkPairing
}

/**
 * Create a fresh pairing: mint the relay webhook + its two fixed messages, make
 * the key, persist it (encrypted), and return the payload to show as a QR.
 * `channelId` is a private relay channel the chosen bot can post webhooks in.
 */
export async function beginPair(botId: string, channelId: string): Promise<PairResult> {
  const token = revealBot(botId)
  if (!token) throw new Error('link: unknown bot or vault locked')

  const hook = await createWebhook(token, channelId)
  const partial: LinkPairing = {
    v: LINK_PROTOCOL_VERSION,
    channelId,
    webhookId: hook.id,
    webhookToken: hook.token,
    stateMessageId: '',
    ackMessageId: '',
    key: newKey()
  }
  // Mint the two fixed messages the host will edit from now on.
  partial.stateMessageId = await postMessage(partial, '{}')
  partial.ackMessageId = await postMessage(partial, '{}')

  if (!setPairing(partial)) {
    // encryption unavailable: roll back the webhook we just made
    await deleteWebhook(partial).catch(() => {})
    throw new Error('link: secure storage unavailable, cannot pair')
  }
  setBotId(botId)
  return { payload: Buffer.from(JSON.stringify(partial), 'utf8').toString('base64'), pairing: partial }
}

/** Drop the pairing and delete the relay webhook so the phone loses all access. */
export async function unpair(): Promise<void> {
  const p = getPairing()
  if (p) await deleteWebhook(p).catch(() => {})
  clearPairing()
  setBotId(null)
}
