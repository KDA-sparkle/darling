import { app, safeStorage } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { vaultFile, writeFileAtomic } from '../vaultFile'
import { sealedWatch, secretsSaved } from '../sealedUrl'
import type { BhBotRef } from '@shared/bots'

// Shared vault of real Discord *bot* tokens, used by the Bot Hub and by every
// bot script (Greeter first). Each token is stored OS-encrypted (DPAPI on
// Windows, Keychain on macOS, libsecret on Linux), base64-encoded: the file
// alone is useless without the matching OS user session. One bot is added once
// here, then any script can drive it, sharing a single gateway connection.

const DISCORD_API = 'https://discord.com/api/v10'

interface StoredBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  botUserId: string | null
  createdAt: number
  enc: string
}

const dir = join(app.getPath('userData'), 'bots')
const file = join(dir, 'vault.json')

const disk = vaultFile<StoredBot>(file, 'bots')
const watch = sealedWatch('bots', file)
const load = (): StoredBot[] => {
  const bots = disk.read()
  watch(bots.map((b) => b.enc))
  return bots
}

// Ids the user removed, kept beside the vault: an old module store that could not
// be rewritten after its import must not bring them back. Ids are never reused.
const removedFile = join(dir, 'removed.json')

/** Throws on a read error, so that nothing is decided without the list. */
function removedIds(): string[] {
  let text: string
  try {
    text = readFileSync(removedFile, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  try {
    const raw: unknown = JSON.parse(text)
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const meta = (b: StoredBot): BhBotRef => ({
  id: b.id,
  label: b.label,
  botName: b.botName,
  botAvatar: b.botAvatar,
  botUserId: b.botUserId
})

const avatarUrl = (userId: string, hash: string | null): string | null =>
  hash ? `https://cdn.discordapp.com/avatars/${userId}/${hash}.png?size=64` : null

export function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function listBots(): BhBotRef[] {
  return load().map(meta)
}

export function hasBot(id: string): boolean {
  return load().some((b) => b.id === id)
}

export function revealBot(id: string): string | null {
  const b = load().find((x) => x.id === id)
  if (!b) return null
  try {
    return safeStorage.decryptString(Buffer.from(b.enc, 'base64'))
  } catch {
    return null
  }
}

const additions = new Set<(id: string) => void>()

/** For a module that would start a new bot on its own: told once it is in the vault. */
export function onBotAdded(cb: (id: string) => void): () => void {
  additions.add(cb)
  return () => additions.delete(cb)
}

const removals = new Set<(id: string) => void>()

/** For a module that keeps a bot connected: told once it has left the vault. */
export function onBotRemoved(cb: (id: string) => void): () => void {
  removals.add(cb)
  return () => removals.delete(cb)
}

export function removeBot(id: string): BhBotRef[] {
  const bots = disk.open().filter((b) => b.id !== id)
  // Recorded before the vault changes, so closing in between loses nothing.
  try {
    writeFileAtomic(removedFile, JSON.stringify([...new Set([...removedIds(), id])]))
  } catch (e) {
    disk.failed()
    throw new Error(`vault-write-failed (${(e as NodeJS.ErrnoException).code ?? 'ERR'})`)
  }
  disk.write(bots)
  if (!bots.length) secretsSaved(file)
  for (const cb of removals) cb(id)
  return bots.map(meta)
}

/**
 * Patch a vault bot's display profile (label/name/avatar) after it was changed
 * through the Discord API, so every script shows the up-to-date identity. The
 * token is untouched. Returns the updated ref, or null if the id is unknown.
 */
export function updateBotProfile(
  id: string,
  patch: { label?: string; botName?: string | null; botAvatar?: string | null }
): BhBotRef | null {
  const bots = disk.open()
  const b = bots.find((x) => x.id === id)
  if (!b) return null
  if (patch.label !== undefined) b.label = patch.label
  if (patch.botName !== undefined) b.botName = patch.botName
  if (patch.botAvatar !== undefined) b.botAvatar = patch.botAvatar
  disk.write(bots)
  return meta(b)
}

/**
 * Validate a bot token against Discord (GET /users/@me) and, if it is a real
 * bot, store it encrypted with its profile. Rejects user tokens and bad tokens.
 */
export async function addBotValidated(
  label: string,
  token: string
): Promise<{ ok: boolean; error?: string; bot?: BhBotRef }> {
  if (!encryptionAvailable()) return { ok: false, error: 'encryption-unavailable' }
  const clean = (token ?? '').trim()
  if (!clean) return { ok: false, error: 'empty-token' }
  try {
    const r = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bot ${clean}`, 'Content-Type': 'application/json' }
    })
    if (!r.ok) return { ok: false, error: `invalid-token-${r.status}` }
    const u = (await r.json()) as { id: string; username: string; avatar: string | null; bot?: boolean }
    const stored: StoredBot = {
      id: randomUUID(),
      label: (label ?? '').trim() || u.username,
      botName: u.username,
      botAvatar: avatarUrl(u.id, u.avatar),
      botUserId: u.id,
      createdAt: Date.now(),
      enc: safeStorage.encryptString(clean).toString('base64')
    }
    const bots = disk.open()
    bots.push(stored)
    disk.write(bots)
    for (const cb of additions) cb(stored.id)
    return { ok: true, bot: meta(stored) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/**
 * Import a bot token into the vault, keeping an explicit id (used to migrate a
 * module's own bot store into the shared vault without breaking the ids that
 * its saved rules already reference). No REST call: metadata is passed in.
 * Skips the import when that id is already present.
 */
export function importBot(
  input: {
    id: string
    label: string
    token: string
    botName: string | null
    botAvatar: string | null
    botUserId: string | null
  },
  quiet = false
): boolean {
  if (!encryptionAvailable()) return false
  const clean = (input.token ?? '').trim()
  if (!clean) return false
  const bots = disk.open(quiet)
  if (bots.some((b) => b.id === input.id)) return false
  bots.push({
    id: input.id,
    label: input.label || input.botName || 'bot',
    botName: input.botName,
    botAvatar: input.botAvatar,
    botUserId: input.botUserId,
    createdAt: Date.now(),
    enc: safeStorage.encryptString(clean).toString('base64')
  })
  disk.write(bots, quiet)
  return true
}

/**
 * Moves the bots of a module's old private store into the shared vault, keeping
 * their ids. Returns those still to import (unreadable vault or token, no
 * encryption): the caller keeps them and retries at the next launch. A bot the
 * user removed since is done with.
 */
export function importLegacyBots<
  T extends { id: string; label: string; enc: string; botName: string | null; botAvatar: string | null }
>(legacy: T[]): T[] {
  let done: Set<string>
  try {
    done = new Set([...disk.open(true).map((b) => b.id), ...removedIds()])
  } catch {
    return legacy
  }
  return legacy.filter((b) => {
    if (done.has(b.id)) return false
    try {
      const token = safeStorage.decryptString(Buffer.from(b.enc, 'base64'))
      const input = { id: b.id, label: b.label, token, botName: b.botName, botAvatar: b.botAvatar, botUserId: null }
      return !importBot(input, true)
    } catch {
      return true
    }
  })
}
