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
  const c = (await SecureStorage.get(COUNTERS)) as (Counters & { webhookId?: string }) | null
  // Counters belong to one pairing: never reuse them for another webhook.
  return { pairing, counters: c && c.webhookId === pairing.webhookId ? c : newCounters() }
}

/**
 * Re-scanning the same code keeps the counters: the PC would refuse a phone that
 * starts again from 1.
 */
export async function savePairing(p: LinkPairing): Promise<Counters> {
  const c = (await SecureStorage.get(COUNTERS)) as (Counters & { webhookId?: string }) | null
  const counters = c && c.webhookId === p.webhookId ? c : newCounters()
  await SecureStorage.set(COUNTERS, { ...counters, webhookId: p.webhookId })
  await SecureStorage.set(PAIRING, p as unknown as Record<string, unknown>)
  return counters
}

export async function saveCounters(p: LinkPairing, c: Counters): Promise<void> {
  await SecureStorage.set(COUNTERS, { ...c, webhookId: p.webhookId })
}

/** Forget the PC. The counters stay, in case the same code is scanned again. */
export async function forgetPairing(): Promise<void> {
  await SecureStorage.remove(PAIRING)
}
