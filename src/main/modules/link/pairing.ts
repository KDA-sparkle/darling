// Pairing for the PC <-> phone link (v2: bot-free).
//
// No Discord token, no webhook, no account: pairing just mints a random topic
// root and a 256-bit key. Both are the whole secret. The bot token is never
// touched here and never leaves the PC.
//
// A pairing payload is base64(JSON(LinkPairing)): the QR encodes it, and the
// typed fallback is that same string pasted whole (a short code cannot carry
// the 256-bit key without becoming guessable offline).

import { randomBytes } from 'node:crypto'
import { LINK_DEFAULT_RELAY, LINK_PROTOCOL_VERSION, type LinkPairing } from '@shared/link'
import { newKey } from './crypto'
import { getPairing, setPairing, clearPairing } from './store'

export interface PairResult {
  /** base64(JSON(LinkPairing)) for the QR and the pasted fallback */
  payload: string
  pairing: LinkPairing
}

/** base64url of 32 random bytes: 43 chars, within the relay's topic charset. */
function mintTopic(): string {
  return randomBytes(32).toString('base64url')
}

/** Normalize a user-supplied relay URL, or fall back to the default. */
function normalizeRelay(relay?: string): string {
  const r = (relay ?? '').trim().replace(/\/+$/, '')
  if (!r) return LINK_DEFAULT_RELAY
  if (!/^https?:\/\/[^\s/]+/i.test(r)) throw new Error('link: invalid relay URL')
  return r
}

/**
 * Create a fresh pairing: mint the topic + key, persist it (encrypted), and
 * return the payload to show as a QR. Nothing is created on the relay (topics
 * are implicit), so there is nothing to roll back and nothing to delete.
 */
export async function beginPair(relay?: string): Promise<PairResult> {
  const pairing: LinkPairing = {
    v: LINK_PROTOCOL_VERSION,
    relay: normalizeRelay(relay),
    topic: mintTopic(),
    key: newKey()
  }
  if (!setPairing(pairing)) throw new Error('link: secure storage unavailable, cannot pair')
  return { payload: Buffer.from(JSON.stringify(pairing), 'utf8').toString('base64'), pairing }
}

/** Drop the pairing so the phone loses all access. Nothing to delete on the relay. */
export async function unpair(): Promise<void> {
  if (getPairing()) clearPairing()
}
