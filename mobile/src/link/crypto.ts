// WebCrypto twin of the desktop src/main/modules/link/crypto.ts: AES-256-GCM,
// 12-byte iv, 16-byte tag appended to the ciphertext, AAD from LINK_AAD.
import { LINK_AAD, type LinkEnvelope } from '@shared/link'

const enc = new TextEncoder()
const dec = new TextDecoder()

export function b64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToB64(b: Uint8Array): string {
  let bin = ''
  for (const x of b) bin += String.fromCharCode(x)
  return btoa(bin)
}

/** The key is imported as non-extractable: once loaded, its bytes cannot be read back. */
export function importKey(keyB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', b64ToBytes(keyB64), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

type Head = Pick<LinkEnvelope, 'v' | 'from' | 'seq' | 'mid' | 'part' | 'parts'>

export async function seal(key: CryptoKey, plaintext: string, head: Head): Promise<LinkEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(LINK_AAD(head)) },
    key,
    enc.encode(plaintext)
  )
  return { ...head, iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ct)) }
}

/** Throws when the key is wrong or anything in the envelope was altered. */
export async function open(key: CryptoKey, env: LinkEnvelope): Promise<string> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(env.iv), additionalData: enc.encode(LINK_AAD(env)) },
    key,
    b64ToBytes(env.ct)
  )
  return dec.decode(pt)
}
