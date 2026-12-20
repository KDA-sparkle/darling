// Persistence for the PC <-> phone link, at userData/link/store.json.
//
// The pairing holds secrets (the relay webhook token + the 256-bit AES key), so
// it is encrypted at rest with safeStorage, exactly like the bot vault. The seq
// counters are not secret: `outSeq` is the host's own monotonic counter, and
// `lastRemoteSeq` is the highest remote seq accepted so far (the replay guard,
// persisted so a restart cannot accept an old command again).

import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { LinkPairing } from '@shared/link'

const dir = join(app.getPath('userData'), 'link')
const file = join(dir, 'store.json')

interface RawStore {
  /** the module's own on/off */
  enabled: boolean
  /** vault bot id used as the relay gateway listener (null = not chosen) */
  botId: string | null
  /** safeStorage base64 of JSON(LinkPairing), or null when unpaired */
  pairingEnc: string | null
  /** host's next outgoing seq */
  outSeq: number
  /** highest remote seq accepted (strictly-increasing replay guard) */
  lastRemoteSeq: number
  /** vault bot ids the remote asked the PC to keep online (per-bot enable). No secret. */
  keptBots: string[]
}

const EMPTY: RawStore = { enabled: false, botId: null, pairingEnc: null, outSeq: 1, lastRemoteSeq: 0, keptBots: [] }

function load(): RawStore {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<RawStore>
    return {
      enabled: raw.enabled === true,
      botId: typeof raw.botId === 'string' ? raw.botId : null,
      pairingEnc: typeof raw.pairingEnc === 'string' ? raw.pairingEnc : null,
      outSeq: typeof raw.outSeq === 'number' && raw.outSeq >= 1 ? raw.outSeq : 1,
      lastRemoteSeq: typeof raw.lastRemoteSeq === 'number' && raw.lastRemoteSeq >= 0 ? raw.lastRemoteSeq : 0,
      keptBots: Array.isArray(raw.keptBots) ? raw.keptBots.filter((x): x is string => typeof x === 'string') : []
    }
  } catch {
    return { ...EMPTY }
  }
}

export function getEnabled(): boolean {
  return load().enabled
}

export function setEnabled(on: boolean): void {
  const s = load()
  s.enabled = on
  persist(s)
}

export function getKeptBots(): string[] {
  return load().keptBots
}

export function setBotKept(botId: string, on: boolean): void {
  const s = load()
  const set = new Set(s.keptBots)
  if (on) set.add(botId)
  else set.delete(botId)
  s.keptBots = [...set]
  persist(s)
}

function persist(s: RawStore): void {
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* already exists */
  }
  writeFileSync(file, JSON.stringify(s, null, 2), 'utf8')
}

export function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function isPaired(): boolean {
  return getPairing() !== null
}

export function getBotId(): string | null {
  return load().botId
}

export function setBotId(id: string | null): void {
  const s = load()
  s.botId = id
  persist(s)
}

/** Decrypt and return the current pairing, or null when unpaired / undecryptable / an older incompatible version. */
export function getPairing(): LinkPairing | null {
  const s = load()
  if (!s.pairingEnc) return null
  try {
    const json = safeStorage.decryptString(Buffer.from(s.pairingEnc, 'base64'))
    const p = JSON.parse(json) as Partial<LinkPairing>
    // A pairing from the old (Discord-webhook) transport has no topic/relay: it is unusable now, so read as unpaired.
    if (typeof p.topic !== 'string' || typeof p.relay !== 'string' || typeof p.key !== 'string') return null
    return p as LinkPairing
  } catch {
    return null
  }
}

/** Store a new pairing (encrypted). Refuses when encryption is unavailable, like the vault. */
export function setPairing(p: LinkPairing): boolean {
  if (!encryptionAvailable()) return false
  const s = load()
  s.pairingEnc = safeStorage.encryptString(JSON.stringify(p)).toString('base64')
  // a fresh pairing resets the sequence windows on this side
  s.outSeq = 1
  s.lastRemoteSeq = 0
  persist(s)
  return true
}

/** Drop the pairing (on unpair). Nothing to delete on the relay (topics are implicit). */
export function clearPairing(): void {
  const s = load()
  s.pairingEnc = null
  s.outSeq = 1
  s.lastRemoteSeq = 0
  persist(s)
}

/** Reserve and persist the next outgoing seq for a host-sent envelope. */
export function nextOutSeq(): number {
  const s = load()
  const seq = s.outSeq
  s.outSeq = seq + 1
  persist(s)
  return seq
}

export function getLastRemoteSeq(): number {
  return load().lastRemoteSeq
}

/**
 * Accept a remote seq if and only if it is strictly greater than the last one
 * seen; persists the new high-water mark. Returns false for stale/replayed seqs.
 */
export function acceptRemoteSeq(seq: number): boolean {
  const s = load()
  if (!(seq > s.lastRemoteSeq)) return false
  s.lastRemoteSeq = seq
  persist(s)
  return true
}
