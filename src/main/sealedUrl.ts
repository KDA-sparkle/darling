import { safeStorage } from 'electron'
import { reportProblem, settleProblems } from "./vaultFile";

const told = new Set<string>()

/** Once per file and launch: a secret in it has to be typed again on this PC. */
export function reportReenter(name: string, path: string): void {
  if (told.has(path)) return
  told.add(path)
  reportProblem(name, 'reenter', path)
}

/** The secrets of this file are saved and readable here again. */
export function secretsSaved(path: string, kinds: ('reenter' | 'noKey')[] = ['reenter']): void {
  if (kinds.includes('reenter')) told.delete(path)
  settleProblems(path, kinds)
}

/** Watches a vault for blobs sealed on another PC or account. They are kept. */
export function sealedWatch(name: string, path: string): (blobs: (string | undefined)[]) => void {
  const fine = new Set<string>()
  return (blobs) => {
    if (!canSeal()) return
    for (const blob of blobs) {
      if (!blob || fine.has(blob)) continue
      try {
        safeStorage.decryptString(Buffer.from(blob, 'base64'))
        fine.add(blob)
      } catch {
        return reportReenter(name, path)
      }
    }
    // an empty list may only be a failed read
    if (told.has(path) && blobs.some(Boolean)) secretsSaved(path)
  }
}


// Webhook URLs are secrets (anyone holding one can post): on disk they are a
// safeStorage blob in `<key>Enc`, the `<key>` field itself left empty.

export function canSeal(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function seal(url: string): string | null {
  if (!canSeal()) return null
  try {
    return safeStorage.encryptString(url).toString('base64')
  } catch {
    return null
  }
}

/** What is known of one saved URL: the blob, and the value it stands for. */
export interface Secret {
  enc?: string
  /** Undefined while the blob cannot be decrypted: it is then kept as is. */
  plain?: string
}

type Obj = Record<string, unknown>

/** Decrypts `o[key]` in place (clear values from older versions are taken as they are). */
export function openUrl(o: Obj, key: string): Secret {
  const enc = o[`${key}Enc`]
  delete o[`${key}Enc`]
  if (typeof o[key] === 'string' && o[key]) return { plain: o[key] as string }
  if (typeof enc !== 'string' || !enc) return {}
  try {
    const plain = safeStorage.decryptString(Buffer.from(enc, 'base64'))
    o[key] = plain
    return { enc, plain }
  } catch {
    o[key] = ''
    return { enc }
  }
}

/** Encrypts `o[key]` in place. Without encryption an existing URL stays clear rather than be lost. */
export function sealUrl(o: Obj, key: string, secret: Secret): void {
  const url = typeof o[key] === 'string' ? (o[key] as string) : ''
  if (url) {
    const enc = url === secret.plain && secret.enc ? secret.enc : seal(url)
    secret.plain = url
    secret.enc = enc ?? undefined
  } else if (secret.plain !== undefined) {
    // deleted by the user: it must not come back
    secret.plain = undefined
    secret.enc = undefined
  }
  if (secret.enc) {
    o[key] = ''
    o[`${key}Enc`] = secret.enc
  }
}

/** True when the text holds a clear URL under `key`: it must not be duplicated. */
export const hasClearUrl = (text: string, key: string): boolean => new RegExp(`"${key}"\\s*:\\s*"(?!")`).test(text)

/** Blanks every URL under `key`, and any webhook path, even in a damaged file. */
export const redactUrls =
  (key: string) =>
  (bytes: Buffer): Buffer =>
    Buffer.from(
      bytes
        .toString('utf8')
        .replace(new RegExp(`("${key}(?:Enc)?"\\s*:\\s*")(?:\\\\.|[^"\\\\])+`, 'g'), '$1***')
        .replace(/(webhooks\\?\/)[\w\-./\\]+/g, '$1***')
    )
