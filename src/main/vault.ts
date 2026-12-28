import { app, safeStorage, session } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { vaultFile } from './vaultFile'
import { sealedWatch, secretsSaved } from './sealedUrl'
import type { VaultEntryMeta } from '@shared/ipc'

// On-disk shape: the token is stored as an OS-encrypted blob (DPAPI on Windows,
// Keychain on macOS, libsecret on Linux), base64-encoded. Without the matching
// OS user session the blob cannot be decrypted, so the file alone is useless.
// Each account also carries its own device secrets (cf_clearance cookie +
// activity fingerprint), encrypted the same way, so switching accounts never
// leaks one account's device identity onto another.
interface StoredEntry {
  id: string
  label: string
  username: string | null
  createdAt: number
  enc: string
  cookieEnc?: string
  fpEnc?: string
  /** Electron session partition (persist:...) holding this account's live web
   *  login, used to refresh the token silently. Not a secret, just an id. */
  partition?: string
}

export type VaultSecret = 'cookie' | 'fingerprint'

const dataDir = join(app.getPath('userData'), 'data')
const vaultPath = join(dataDir, 'vault.json')

const disk = vaultFile<StoredEntry>(vaultPath, 'accounts')
const watch = sealedWatch('accounts', vaultPath)
const check = (entries: StoredEntry[]): void =>
  watch(
    entries.map((e) => e.enc),
    entries.map((e) => e.cookieEnc),
    entries.map((e) => e.fpEnc)
  )
const load = (): StoredEntry[] => {
  const entries = disk.read()
  check(entries)
  return entries
}

const meta = (e: StoredEntry): VaultEntryMeta => ({
  id: e.id,
  label: e.label,
  username: e.username,
  createdAt: e.createdAt,
  hasCookie: !!e.cookieEnc,
  hasFingerprint: !!e.fpEnc,
  hasSession: !!e.partition
})

export function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function listEntries(): VaultEntryMeta[] {
  return load().map(meta)
}

export function addEntry(
  label: string,
  token: string,
  username: string | null = null,
  cookie: string | null = null,
  partition: string | null = null
): VaultEntryMeta[] {
  if (!encryptionAvailable()) throw new Error('encryption-unavailable')
  const clean = token.trim()
  if (!clean) throw new Error('empty-token')
  const enc = safeStorage.encryptString(clean).toString('base64')
  const ck = (cookie ?? '').trim()
  const part = (partition ?? '').trim()
  const entries = disk.open()
  entries.push({
    id: randomUUID(),
    label: label.trim() || 'token',
    username: username?.trim() || null,
    createdAt: Date.now(),
    enc,
    cookieEnc: ck ? safeStorage.encryptString(ck).toString('base64') : undefined,
    partition: part || undefined
  })
  disk.write(entries)
  return entries.map(meta)
}

/** Read one of an entry's device secrets (cookie / fingerprint), or null. */
export function revealEntrySecret(id: string, kind: VaultSecret): string | null {
  const entry = load().find((e) => e.id === id)
  if (!entry) return null
  const blob = kind === 'cookie' ? entry.cookieEnc : entry.fpEnc
  if (!blob) return null
  try {
    return safeStorage.decryptString(Buffer.from(blob, 'base64'))
  } catch {
    return null
  }
}

/** Set (or clear, when value is empty) one of an entry's device secrets. */
export function setEntrySecret(id: string, kind: VaultSecret, value: string): VaultEntryMeta[] {
  const entries = disk.open()
  const entry = entries.find((e) => e.id === id)
  if (!entry) return entries.map(meta)
  const v = (value ?? '').trim()
  const enc = v && encryptionAvailable() ? safeStorage.encryptString(v).toString('base64') : undefined
  if (kind === 'cookie') entry.cookieEnc = enc
  else entry.fpEnc = enc
  disk.write(entries)
  check(entries)
  return entries.map(meta)
}

/** Replace an entry's token, re-encrypting it. Keeps label, username and
 *  the device secrets (cookie / fingerprint) untouched. */
export function setEntryToken(id: string, token: string): VaultEntryMeta[] {
  if (!encryptionAvailable()) throw new Error('encryption-unavailable')
  const clean = token.trim()
  if (!clean) throw new Error('empty-token')
  const entries = disk.open()
  const entry = entries.find((e) => e.id === id)
  if (!entry) return entries.map(meta)
  entry.enc = safeStorage.encryptString(clean).toString('base64')
  disk.write(entries)
  check(entries)
  return entries.map(meta)
}

/** The persistent session partition bound to an account, or null. Used to
 *  refresh the token silently from the still-alive web login. */
export function revealEntryPartition(id: string): string | null {
  const entry = load().find((e) => e.id === id)
  return entry?.partition ?? null
}

export function revealEntry(id: string): string | null {
  const entry = load().find((e) => e.id === id)
  if (!entry) return null
  try {
    return safeStorage.decryptString(Buffer.from(entry.enc, 'base64'))
  } catch {
    return null
  }
}

export function removeEntry(id: string): VaultEntryMeta[] {
  const all = disk.open()
  const gone = all.find((e) => e.id === id)
  const entries = all.filter((e) => e.id !== id)
  disk.write(entries)
  check(entries)
  // the watch ignores an empty list: here it is a real one
  if (!entries.length) secretsSaved(vaultPath)
  // Wipe the account's persistent web session from disk too, so a removed
  // account leaves no live login behind. Best-effort, never blocks removal.
  if (gone?.partition) {
    try {
      void session.fromPartition(gone.partition).clearStorageData()
    } catch {
      /* best-effort */
    }
  }
  return entries.map(meta)
}
