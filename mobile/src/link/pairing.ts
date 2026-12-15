import { LINK_PROTOCOL_VERSION, type LinkPairing } from '@shared/link'
import { b64ToBytes } from './crypto'

export type PairingError = 'format' | 'version'

const ID = /^\d{5,25}$/

/**
 * Decode base64(JSON(LinkPairing)) from a QR or a paste. Every field is checked:
 * the ids and the token end up in a URL, and the payload comes from outside.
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
  const ids = ['channelId', 'webhookId', 'stateMessageId', 'ackMessageId']
  let keyLen = 0
  try {
    keyLen = b64ToBytes(str('key')).length
  } catch {
    /* stays 0 */
  }
  if (o.v !== LINK_PROTOCOL_VERSION || !ids.every((k) => ID.test(str(k))) || !/^[\w-]{20,200}$/.test(str('webhookToken')) || keyLen !== 32)
    return { ok: false, error: 'format' }
  return {
    ok: true,
    pairing: {
      v: LINK_PROTOCOL_VERSION,
      channelId: str('channelId'),
      webhookId: str('webhookId'),
      webhookToken: str('webhookToken'),
      stateMessageId: str('stateMessageId'),
      ackMessageId: str('ackMessageId'),
      key: str('key')
    }
  }
}
