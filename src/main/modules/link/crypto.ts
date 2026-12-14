// End-to-end crypto for the PC <-> phone link.
//
// AES-256-GCM. The 256-bit key is generated at pairing and carried only inside
// the pairing payload (QR / pasted string); it never travels over the relay.
// Everything posted to the relay channel is an encrypted LinkEnvelope, so the
// channel only ever holds ciphertext. `v`, `from`, `seq` and the chunk
// coordinates are authenticated as AAD (see LINK_AAD in @shared/link) so they
// cannot be altered or reordered.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { LINK_AAD, type LinkEnvelope, type LinkRole } from '@shared/link'

const ALG = 'aes-256-gcm'
const IV_BYTES = 12
const TAG_BYTES = 16

/** A fresh base64 256-bit key for a new pairing. */
export function newKey(): string {
  return randomBytes(32).toString('base64')
}

function keyBuf(keyB64: string): Buffer {
  const k = Buffer.from(keyB64, 'base64')
  if (k.length !== 32) throw new Error('link: key must be 256-bit')
  return k
}

interface SealParams {
  v: number
  from: LinkRole
  seq: number
  mid?: string
  part?: number
  parts?: number
}

/** Encrypt one plaintext part into an envelope. The caller sets v/from/seq (+ chunk coords). */
export function seal(keyB64: string, plaintext: string, p: SealParams): LinkEnvelope {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALG, keyBuf(keyB64), iv)
  cipher.setAAD(Buffer.from(LINK_AAD(p), 'utf8'))
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  const env: LinkEnvelope = {
    v: p.v,
    from: p.from,
    iv: iv.toString('base64'),
    ct: Buffer.concat([body, tag]).toString('base64'),
    seq: p.seq
  }
  if (p.mid !== undefined) env.mid = p.mid
  if (p.part !== undefined) env.part = p.part
  if (p.parts !== undefined) env.parts = p.parts
  return env
}

/** Decrypt one envelope back to its plaintext part. Throws if the AAD or tag do not verify. */
export function open(keyB64: string, env: LinkEnvelope): string {
  const raw = Buffer.from(env.ct, 'base64')
  if (raw.length < TAG_BYTES) throw new Error('link: ciphertext too short')
  const body = raw.subarray(0, raw.length - TAG_BYTES)
  const tag = raw.subarray(raw.length - TAG_BYTES)
  const decipher = createDecipheriv(ALG, keyBuf(keyB64), Buffer.from(env.iv, 'base64'))
  decipher.setAAD(
    Buffer.from(LINK_AAD({ v: env.v, from: env.from, seq: env.seq, mid: env.mid, part: env.part, parts: env.parts }), 'utf8')
  )
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
}
