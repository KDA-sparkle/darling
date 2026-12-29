import { app, safeStorage, session } from 'electron'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { documentFile, parseObject, vaultFile } from './vaultFile'
import { sealedWatch, secretsSaved } from './sealedUrl'
import type { VaultEntryMeta } from '@shared/ipc'
import { authEvent } from './auth/diagnostics'
import { fp } from './auth/fingerprint'
import { USER_TOKEN_RE } from './auth/tokenShape'

// On-disk shape: the token is stored as an OS-encrypted blob (DPAPI on Windows,
// Keychain on macOS, libsecret on Linux), base64-encoded. Without the matching
// OS user session the blob cannot be decrypted, so the file alone is useless.
// Each account also carries its own device secrets (cf_clearance cookie +
// activity fingerprint), encrypted the same way, so switching accounts never
// leaks one account's device identity onto another.
//
// Every field after `partition` is optional and was added later: an entry
// without them is a normal, older entry, never a corrupt one.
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
  /** Empreinte du blob chiffré (sha256 hex, 16 car.) : un blob abîmé ou
   *  remplacé hors de l'app ne passe plus pour un token. */
  sum?: string
  /** Empreinte non réversible du token en clair (voir auth/fingerprint). */
  storedFp?: string
  /** Quand ce token a été posé (ms). */
  mintedAt?: number
  /** Dernière connexion réussie / ratée avec ce token (ms). */
  lastOkAt?: number
  lastFailAt?: number
  /** Discord a refusé ce token (401) et aucun nouveau n'a pu être obtenu. */
  revokedAt?: number
  /** L'entrée ne se lit plus correctement : signalée, jamais supprimée. */
  corruptAt?: number
}

export type VaultSecret = 'cookie' | 'fingerprint'

/** Lecture typée d'un token : un échec dit pourquoi, au lieu d'un simple null. */
export type TokenRead =
  | { ok: true; token: string }
  | { ok: false; code: 'NOT_FOUND' | 'ENCRYPTION_UNAVAILABLE' | 'DECRYPT_FAILED' | 'VAULT_CORRUPT_ENTRY' }

/** Ce que patchEntry peut changer d'un coup. Un secret vide l'efface ; absent, il reste. */
export interface EntryPatch {
  token?: string
  cookie?: string | null
  fingerprint?: string | null
  lastOkAt?: number
  lastFailAt?: number
  revokedAt?: number | null
}

const sumOf = (enc: string): string => createHash('sha256').update(enc).digest('hex').slice(0, 16)

// A decrypted token is plain printable ASCII, no spaces: anything else means the
// blob decrypted to garbage, and it must not be sent to Discord as a token.
const PLAUSIBLE_TOKEN = /^[\x21-\x7e]{20,300}$/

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

// Empreintes des tokens que Discord a refusés. Gardé HORS de la sauvegarde
// (voir scripts/check-backup-files.mjs) : restaurer une vieille copie du coffre
// ne peut pas faire revenir comme valide un token mort depuis.
interface RevokedDoc {
  fps: string[]
}
const REVOKED_MAX = 200
const revokedFile = documentFile<RevokedDoc>(join(dataDir, 'revoked.json'), {
  name: 'revoked',
  parse: (text) => parseObject<RevokedDoc>(text, (o) => Array.isArray(o.fps)),
  empty: () => ({ fps: [] }),
  bakOf: () => null
})

// read once, then kept in memory: the vault is read on every token use
let revokedCache: string[] | null = null
const revokedFps = (): string[] => (revokedCache ??= revokedFile.load().fps)

function isRevokedFp(value: string | undefined): boolean {
  return !!value && revokedFps().includes(value)
}

function rememberRevoked(value: string | undefined): void {
  if (!value || revokedFps().includes(value)) return
  revokedCache = [...revokedFps(), value].slice(-REVOKED_MAX)
  revokedFile.save({ fps: revokedCache }, true)
}

const load = (): StoredEntry[] => {
  const entries = disk.read()
  check(entries)
  // An entry restored from an older copy carries a token already known dead:
  // flag it again (kept, so its web session can still refresh it).
  const back = entries.filter((e) => !e.revokedAt && isRevokedFp(e.storedFp))
  if (back.length) {
    for (const e of back) {
      authEvent({ severity: 'warn', component: 'vault', operation: 'load', accountId: e.id, storedFp: e.storedFp ?? null, verdict: 'INVALID_CREDENTIAL', message: 'token révoqué revenu par une restauration, signalé' })
    }
    try {
      const fresh = disk.open()
      const now = Date.now()
      for (const e of fresh) if (back.some((b) => b.id === e.id)) e.revokedAt = now
      disk.write(fresh)
      return fresh
    } catch {
      /* the flag is only informative: a locked file must not block the read */
    }
  }
  return entries
}

const meta = (e: StoredEntry): VaultEntryMeta => ({
  id: e.id,
  label: e.label,
  username: e.username,
  createdAt: e.createdAt,
  hasCookie: !!e.cookieEnc,
  hasFingerprint: !!e.fpEnc,
  hasSession: !!e.partition,
  mintedAt: e.mintedAt,
  lastOkAt: e.lastOkAt,
  revoked: !!e.revokedAt,
  corrupt: !!e.corruptAt
})

export function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

const seal = (value: string): string => safeStorage.encryptString(value).toString('base64')

/** Seal a new token into an entry: blob, checksum, fingerprint, date; a new
 *  token clears what was said about the previous one. */
function sealToken(entry: StoredEntry, token: string): void {
  entry.enc = seal(token)
  entry.sum = sumOf(entry.enc)
  entry.storedFp = fp(token)
  entry.mintedAt = Date.now()
  delete entry.revokedAt
  delete entry.corruptAt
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
  const ck = (cookie ?? '').trim()
  const part = (partition ?? '').trim()
  const entries = disk.open()
  const entry: StoredEntry = {
    id: randomUUID(),
    label: label.trim() || 'token',
    username: username?.trim() || null,
    createdAt: Date.now(),
    enc: '',
    cookieEnc: ck ? seal(ck) : undefined,
    partition: part || undefined
  }
  sealToken(entry, clean)
  entries.push(entry)
  disk.write(entries)
  authEvent({ severity: 'info', component: 'vault', operation: 'add', accountId: entry.id, storedFp: entry.storedFp ?? null, partitionPresent: !!entry.partition })
  return entries.map(meta)
}

/**
 * Change several things of one entry in ONE document and ONE atomic write: a
 * crash in between can no longer leave a fresh token next to the cookie of the
 * old one. The other setters are thin wrappers over this.
 */
export function patchEntry(id: string, patch: EntryPatch, corr: string | null = null): VaultEntryMeta[] {
  if (patch.token !== undefined && !encryptionAvailable()) throw new Error('encryption-unavailable')
  const token = patch.token?.trim()
  if (patch.token !== undefined && !token) throw new Error('empty-token')
  const entries = disk.open()
  const entry = entries.find((e) => e.id === id)
  if (!entry) return entries.map(meta)
  const prevFp = entry.storedFp ?? null
  if (token) sealToken(entry, token)
  const secret = (v: string | null | undefined): string | undefined => {
    const t = (v ?? '').trim()
    return t && encryptionAvailable() ? seal(t) : undefined
  }
  if (patch.cookie !== undefined) entry.cookieEnc = secret(patch.cookie)
  if (patch.fingerprint !== undefined) entry.fpEnc = secret(patch.fingerprint)
  if (patch.lastOkAt !== undefined) entry.lastOkAt = patch.lastOkAt
  if (patch.lastFailAt !== undefined) entry.lastFailAt = patch.lastFailAt
  if (patch.revokedAt === null) delete entry.revokedAt
  else if (patch.revokedAt !== undefined) entry.revokedAt = patch.revokedAt
  disk.write(entries)
  check(entries)
  if (token) {
    authEvent({ severity: 'info', component: 'vault', operation: 'write', corr, accountId: id, storedFp: entry.storedFp ?? null, prevFp, mintedAt: entry.mintedAt ?? null })
  }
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
  return patchEntry(id, kind === 'cookie' ? { cookie: value ?? '' } : { fingerprint: value ?? '' })
}

/** Replace an entry's token, re-encrypting it. Keeps label, username and
 *  the device secrets (cookie / fingerprint) untouched. */
export function setEntryToken(id: string, token: string): VaultEntryMeta[] {
  return patchEntry(id, { token })
}

/** Replace an entry's token AND cookie in one write. A null cookie keeps the
 *  stored cookie as it is. */
export function setEntryCredentials(id: string, token: string, cookie: string | null): VaultEntryMeta[] {
  return patchEntry(id, cookie && cookie.trim() ? { token, cookie } : { token })
}

/** Note the outcome of a login with this entry's token (lastOkAt / lastFailAt).
 *  A refusal by Discord also records the token as revoked. */
export function markEntry(id: string, outcome: 'ok' | 'fail' | 'revoked', corr: string | null = null): void {
  const now = Date.now()
  try {
    if (outcome === 'ok') patchEntry(id, { lastOkAt: now })
    else if (outcome === 'fail') patchEntry(id, { lastFailAt: now })
    else {
      const entry = load().find((e) => e.id === id)
      rememberRevoked(entry?.storedFp)
      patchEntry(id, { lastFailAt: now, revokedAt: now })
      authEvent({ severity: 'warn', component: 'vault', operation: 'revoke', corr, accountId: id, storedFp: entry?.storedFp ?? null, verdict: 'INVALID_CREDENTIAL' })
    }
  } catch {
    /* bookkeeping only: a locked vault must not break a connection */
  }
}

/** The persistent session partition bound to an account, or null. Used to
 *  refresh the token silently from the still-alive web login. */
export function revealEntryPartition(id: string): string | null {
  const entry = load().find((e) => e.id === id)
  return entry?.partition ?? null
}

// Flag an entry that no longer reads correctly. Its data is left exactly as
// it is (not rewritten, not deleted), so nothing is lost if the cause is
// outside the app (another Windows session, a sync tool).
function flagCorrupt(id: string): void {
  try {
    const entries = disk.open()
    const entry = entries.find((e) => e.id === id)
    if (!entry || entry.corruptAt) return
    entry.corruptAt = Date.now()
    disk.write(entries)
  } catch {
    /* the flag is only informative */
  }
}

/** Read and check an entry's token. */
export function readToken(id: string, corr: string | null = null): TokenRead {
  const entry = load().find((e) => e.id === id)
  if (!entry) return { ok: false, code: 'NOT_FOUND' }
  const ev = (severity: 'info' | 'warn' | 'error', operation: string, message: string, extra: { fp?: string } = {}): void => {
    authEvent({ severity, component: 'vault', operation, corr, accountId: id, storedFp: entry.storedFp ?? null, message, ...extra })
  }
  if (!encryptionAvailable()) {
    ev('error', 'read', 'chiffrement du système indisponible')
    return { ok: false, code: 'ENCRYPTION_UNAVAILABLE' }
  }
  // A blob that no longer matches its checksum was changed outside the app:
  // it could be another account's blob. Refused, flagged, left untouched.
  if (entry.sum && entry.sum !== sumOf(entry.enc)) {
    ev('error', 'VAULT_CORRUPT_ENTRY', 'empreinte du blob différente')
    flagCorrupt(id)
    return { ok: false, code: 'VAULT_CORRUPT_ENTRY' }
  }
  let token: string
  try {
    token = safeStorage.decryptString(Buffer.from(entry.enc, 'base64'))
  } catch {
    ev('error', 'read', 'déchiffrement impossible (autre session Windows ou blob abîmé)')
    return { ok: false, code: 'DECRYPT_FAILED' }
  }
  if (!PLAUSIBLE_TOKEN.test(token)) {
    ev('error', 'VAULT_CORRUPT_ENTRY', 'le token déchiffré est illisible')
    flagCorrupt(id)
    return { ok: false, code: 'VAULT_CORRUPT_ENTRY' }
  }
  const live = fp(token)
  // Readable but not shaped like a user token (a truncated one, a pasted
  // header): flagged, still served, so a legacy entry keeps working.
  if (!USER_TOKEN_RE.test(token)) {
    ev('warn', 'VAULT_CORRUPT_ENTRY', 'le token n’a pas la forme d’un token utilisateur', { fp: live })
    flagCorrupt(id)
  }
  if (entry.storedFp && entry.storedFp !== live) {
    ev('warn', 'VAULT_INTEGRITY', 'empreinte du token différente de celle enregistrée', { fp: live })
  }
  return { ok: true, token }
}

export function revealEntry(id: string): string | null {
  const r = readToken(id)
  return r.ok ? r.token : null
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
