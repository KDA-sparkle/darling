import type { EventEmitter } from 'node:events'

export type HubLink = 'offline' | 'connecting' | 'online' | 'error'

export interface HubSnapshotEntry {
  accountId: string
  link: HubLink
  tag: string | null
  error: string | null
  users: string[]
}

export interface HubAcquireResult {
  ok: boolean
  client?: unknown
  tag?: string | null
  error?: string
}

export interface HubProfile {
  tag: string | null
  username: string | null
  id: string | null
  avatarUrl: string | null
  nitro: number
  guilds: number
  friends: number
}

export interface SelfbotHub extends EventEmitter {
  /** Wire the silent token-refresh used to auto-reconnect a dead login. */
  setRefresher(
    fn: ((accountId: string) => Promise<string | null | { token: string | null; error?: string }>) | null
  ): void
  snapshot(): HubSnapshotEntry[]
  statusOf(accountId: string): { link: HubLink; tag: string | null; error: string | null }
  get(accountId: string): unknown | null
  profile(accountId: string): HubProfile | null
  acquire(accountId: string, consumerId: string, token: string): Promise<HubAcquireResult>
  release(accountId: string, consumerId: string): void
  disconnectAll(): void
  on(event: 'change', cb: (snapshot: HubSnapshotEntry[]) => void): this
  /** A login outcome for one account: lands on its vault entry. */
  on(event: 'auth', cb: (ev: { accountId: string; outcome: 'ok' | 'fail' | 'revoked' }) => void): this
  off(event: 'change', cb: (snapshot: HubSnapshotEntry[]) => void): this
}

export const hub: SelfbotHub
export default hub
