// Persistence for the PC <-> phone link, at userData/link/store.json.
//
// The pairing holds secrets (the relay webhook token + the 256-bit AES key), so
// it is encrypted at rest with safeStorage, exactly like the bot vault. The seq
// counters are not secret: `outSeq` is the host's own monotonic counter, and
// `lastRemoteSeq` is the highest remote seq accepted so far (the replay guard,
// persisted so a restart cannot accept an old command again).

import { app, safeStorage } from 'electron'
import { join } from 'node:path'
import type { LinkPairing } from '@shared/link'
import { guardedFile, parseObject } from '../../vaultFile'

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

// The .bak keeps the settings only. An older copy of the counters would let old
// commands be replayed and reuse sent numbers, so a store without counters (a
// restored one) has no pairing: the phone is paired again, with a new key.
export function parseLinkStore(text: string): RawStore | null {
  const raw = parseObject<Partial<RawStore>>(text)
  if (!raw) return null
  const counters = typeof raw.outSeq === 'number' && typeof raw.lastRemoteSeq === 'number'
  return {
    enabled: raw.enabled === true,
    botId: typeof raw.botId === 'string' ? raw.botId : null,
    pairingEnc: counters && typeof raw.pairingEnc === 'string' ? raw.pairingEnc : null,
    outSeq: counters && raw.outSeq! >= 1 ? raw.outSeq! : 1,
    lastRemoteSeq: counters && raw.lastRemoteSeq! >= 0 ? raw.lastRemoteSeq! : 0,
    keptBots: Array.isArray(raw.keptBots) ? raw.keptBots.filter((x): x is string => typeof x === 'string') : []
  }
}

export function linkSettingsOnly(text: string): string | null {
  const s = parseLinkStore(text)
  return s && JSON.stringify({ enabled: s.enabled, botId: s.botId, keptBots: s.keptBots }, null, 2)
}

const disk = guardedFile<RawStore>(file, {
  name: 'link',
  parse: parseLinkStore,
  empty: () => ({ ...EMPTY }),
  bakOf: linkSettingsOnly,
  // counters are saved per message: never stall the app on a lock
  retryMs: 30
})
const load = (): RawStore => disk.read()

/** Read, change, save. False when nothing could be saved (the user is told). */
function update(change: (s: RawStore) => boolean | void): boolean {
  try {
    const s = disk.open()
    if (change(s) === false) return false
    disk.write(s)
    return true
  } catch {
    return false
  }
}

export function getEnabled(): boolean {
  return load().enabled
}

export function setEnabled(on: boolean): void {
  update((s) => {
    s.enabled = on
  })
}

export function getKeptBots(): string[] {
  return load().keptBots
}

/** False when the choice could not be saved. */
export function setBotKept(botId: string, on: boolean): boolean {
  return update((s) => {
    const set = new Set(s.keptBots)
    if (on) set.add(botId)
    else set.delete(botId)
    s.keptBots = [...set]
  })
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
  update((s) => {
    s.botId = id
  })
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
  const sealed = safeStorage.encryptString(JSON.stringify(p)).toString('base64')
  return update((s) => {
    issued = 0
    s.pairingEnc = sealed
    // a fresh pairing resets the sequence windows on this side
    s.outSeq = 1
    s.lastRemoteSeq = 0
  })
}

/** Drop the pairing (on unpair). Nothing to delete on the relay (topics are implicit). */
export function clearPairing(): void {
  issued = 0
  update((s) => {
    s.pairingEnc = null
    s.outSeq = 1
    s.lastRemoteSeq = 0
  })
}

// Highest seq handed out since launch: not reused even if it could not be saved.
let issued = 0

/** Reserve and persist the next outgoing seq for a host-sent envelope. */
export function nextOutSeq(): number {
  let seq = 0
  const saved = update((s) => {
    seq = Math.max(s.outSeq, issued + 1)
    s.outSeq = seq + 1
  })
  if (!saved && !seq) seq = Math.max(load().outSeq, issued + 1)
  issued = seq
  return seq
}

export function getLastRemoteSeq(): number {
  return load().lastRemoteSeq
}

/**
 * Accept a remote seq if and only if it is strictly greater than the last one
 * seen; persists the new high-water mark. Returns false for stale/replayed seqs,
 * and when the mark cannot be saved (the command could be replayed after a restart).
 */
export function acceptRemoteSeq(seq: number): boolean {
  return update((s) => {
    if (!(seq > s.lastRemoteSeq)) return false
    s.lastRemoteSeq = seq
    return true
  })
}
