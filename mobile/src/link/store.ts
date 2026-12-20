// Pairing and counters, encrypted by the Android Keystore. In a desktop browser
// (development only) the plugin falls back to plain localStorage.
import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import type { LinkPairing } from '@shared/link'
import { newCounters, type Counters } from './client'

const PAIRING = 'pairing'
const COUNTERS = 'counters'

export async function loadPairing(): Promise<{ pairing: LinkPairing; counters: Counters } | null> {
  const pairing = (await SecureStorage.get(PAIRING)) as LinkPairing | null
  if (!pairing) return null
  const c = (await SecureStorage.get(COUNTERS)) as (Counters & { topic?: string }) | null
  // Counters belong to one pairing: never reuse them for another topic.
  return { pairing, counters: c && c.topic === pairing.topic ? c : newCounters() }
}

/**
 * Re-scanning the same code keeps the counters: the PC would refuse a phone that
 * starts again from 1.
 */
export async function savePairing(p: LinkPairing): Promise<Counters> {
  const c = (await SecureStorage.get(COUNTERS)) as (Counters & { topic?: string }) | null
  const counters = c && c.topic === p.topic ? c : newCounters()
  await SecureStorage.set(COUNTERS, { ...counters, topic: p.topic })
  await SecureStorage.set(PAIRING, p as unknown as Record<string, unknown>)
  return counters
}

export async function saveCounters(p: LinkPairing, c: Counters): Promise<void> {
  await SecureStorage.set(COUNTERS, { ...c, topic: p.topic })
}

/** Forget the PC. The counters stay, in case the same code is scanned again. */
export async function forgetPairing(): Promise<void> {
  await SecureStorage.remove(PAIRING)
}
