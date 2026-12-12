import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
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

function load(): StoredBot[] {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(raw) ? (raw as StoredBot[]) : []
  } catch {
    return []
  }
}

function persist(bots: StoredBot[]): void {
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* already exists */
  }
  writeFileSync(file, JSON.stringify(bots, null, 2), 'utf8')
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

export function removeBot(id: string): BhBotRef[] {
  const bots = load().filter((b) => b.id !== id)
  persist(bots)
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
  const bots = load()
  const b = bots.find((x) => x.id === id)
  if (!b) return null
  if (patch.label !== undefined) b.label = patch.label
  if (patch.botName !== undefined) b.botName = patch.botName
  if (patch.botAvatar !== undefined) b.botAvatar = patch.botAvatar
  persist(bots)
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
    const bots = load()
    bots.push(stored)
    persist(bots)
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
export function importBot(input: {
  id: string
  label: string
  token: string
  botName: string | null
  botAvatar: string | null
  botUserId: string | null
}): boolean {
  if (!encryptionAvailable()) return false
  const clean = (input.token ?? '').trim()
  if (!clean) return false
  const bots = load()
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
  persist(bots)
  return true
}
