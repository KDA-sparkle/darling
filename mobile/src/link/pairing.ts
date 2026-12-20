import { LINK_PROTOCOL_VERSION, LINK_TOPIC_RE, type LinkPairing } from '@shared/link'
import { b64ToBytes } from './crypto'

export type PairingError = 'format' | 'version'

/**
 * Decode base64(JSON(LinkPairing)) from a QR or a paste. Every field is checked:
 * the relay URL and topic end up in a request URL, so they are validated, and
 * the key must be exactly 32 bytes. The payload comes from outside, so nothing
 * is trusted.
 */
export function parsePairing(raw: string): { ok: true; pairing: LinkPairing } | { ok: false; error: PairingError } {
  let o: Record<string, unknown>
  try {
    // messaging apps and terminals like to wrap long strings
    o = JSON.parse(new TextDecoder().decode(b64ToBytes(raw.replace(/\s+/g, '')))) as Record<string, unknown>
  } catch {
    return { ok: false, error: 'format' }
  }
  if (!o || typeof o !== 'object') return { ok: false, error: 'format' }
  if (typeof o.v === 'number' && o.v !== LINK_PROTOCOL_VERSION) return { ok: false, error: 'version' }
  const str = (k: string): string => (typeof o[k] === 'string' ? (o[k] as string) : '')
  let keyLen = 0
  try {
    keyLen = b64ToBytes(str('key')).length
  } catch {
    /* stays 0 */
  }
  const relay = str('relay')
  const relayOk = /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/\S*)?$/.test(relay) && relay.length <= 200
  if (o.v !== LINK_PROTOCOL_VERSION || !relayOk || !LINK_TOPIC_RE.test(str('topic')) || keyLen !== 32)
    return { ok: false, error: 'format' }
  return {
    ok: true,
    pairing: {
      v: LINK_PROTOCOL_VERSION,
      relay: relay.replace(/\/+$/, ''),
      topic: str('topic'),
      key: str('key')
    }
  }
}
