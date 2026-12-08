import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { VaultEntryMeta } from '@shared/ipc'

// On-disk shape: the token is stored as an OS-encrypted blob (DPAPI on Windows,
// Keychain on macOS, libsecret on Linux), base64-encoded. Without the matching
// OS user session the blob cannot be decrypted, so the file alone is useless.
interface StoredEntry extends VaultEntryMeta {
  enc: string
}

const dataDir = join(app.getPath('userData'), 'data')
const vaultPath = join(dataDir, 'vault.json')

function load(): StoredEntry[] {
  try {
    const raw = JSON.parse(readFileSync(vaultPath, 'utf8'))
    return Array.isArray(raw) ? (raw as StoredEntry[]) : []
  } catch {
    return []
  }
}

function persist(entries: StoredEntry[]): void {
  try {
    mkdirSync(dataDir, { recursive: true })
  } catch {
    /* already exists */
  }
  writeFileSync(vaultPath, JSON.stringify(entries, null, 2), 'utf8')
}

const meta = (e: StoredEntry): VaultEntryMeta => ({
  id: e.id,
  label: e.label,
  username: e.username,
  createdAt: e.createdAt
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

export function addEntry(label: string, token: string, username: string | null = null): VaultEntryMeta[] {
  if (!encryptionAvailable()) throw new Error('encryption-unavailable')
  const clean = token.trim()
  if (!clean) throw new Error('empty-token')
  const enc = safeStorage.encryptString(clean).toString('base64')
  const entries = load()
  entries.push({
    id: randomUUID(),
    label: label.trim() || 'token',
    username: username?.trim() || null,
    createdAt: Date.now(),
    enc
  })
  persist(entries)
  return entries.map(meta)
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
  const entries = load().filter((e) => e.id !== id)
  persist(entries)
  return entries.map(meta)
}
