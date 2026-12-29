// What lands on a saved account from outside the vault: the hub's login results
// and a token pasted by hand. A removed account also leaves the hub from here.
import { entryUserId, markEntry, onEntryRemoved, setEntryToken } from './vault'
import { hub } from './selfbot/hub'
import { identify } from './token-login'
import { userIdFromToken } from './auth/tokenShape'
import { authEvent, newCorr } from './auth/diagnostics'
import { fp } from './auth/fingerprint'
import type { VaultEntryMeta } from '@shared/ipc'

// What the hub learns about a login lands on the vault entry: lastOkAt,
// lastFailAt, and revokedAt once Discord refused the token for good. Throttled
// per account, so a flapping connection does not rewrite the file in a loop.
const MARK_EVERY_MS = 10 * 60 * 1000
const lastMark = new Map<string, number>()

export function onHubAuth(ev: { accountId: string; outcome: 'ok' | 'fail' | 'revoked'; user?: { id: string; fp: string } }): void {
  const key = `${ev.accountId}:${ev.outcome}`
  const now = Date.now()
  if (ev.outcome !== 'revoked' && now - (lastMark.get(key) ?? 0) < MARK_EVERY_MS) return
  lastMark.set(key, now)
  // the success that follows a refusal lifts it: never held back by the throttle
  if (ev.outcome === 'revoked') lastMark.delete(`${ev.accountId}:ok`)
  markEntry(ev.accountId, ev.outcome, null, ev.user ?? null)
}

onEntryRemoved((id) => hub.forget(id))

/** A token pasted over a saved one must be of the same account. When Discord
 *  cannot be asked, what the token says of itself is all there is to compare. */
export async function pasteToken(id: string, token: string): Promise<VaultEntryMeta[]> {
  const corr = newCorr()
  const expected = entryUserId(id)
  const who = await identify(token, corr, id)
  if (who.verdict.kind === 'INVALID_CREDENTIAL') throw new Error('invalid-token')
  const got = who.user?.userId ?? userIdFromToken(token)
  if (expected && got && got !== expected) {
    authEvent({ severity: 'warn', component: 'ipc', operation: 'set-token', corr, accountId: id, fp: fp(token), recoveryResult: 'account-mismatch' })
    throw new Error('account-mismatch')
  }
  return setEntryToken(id, token, who.user?.userId ?? null)
}
