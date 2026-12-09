// Contract for the Friend Manager — lists an account's relationships (friends,
// pending requests, blocked) and manages them: bulk-remove friends, accept /
// decline / cancel requests, unblock. REST only (/users/@me/relationships) with
// the vault token (selfbot, against Discord's ToS). The user's OWN accounts.

export type FrType = 'friend' | 'incoming' | 'outgoing' | 'blocked'

export interface FrRelation {
  id: string // == user id
  type: FrType
  username: string
  globalName: string | null
  avatar: string | null // full CDN URL
}

export type FrLink = 'offline' | 'loading' | 'ready' | 'error'

export interface FrState {
  accountId: string | null
  link: FrLink
  error: string | null
  relations: FrRelation[]
}

export const FR = {
  load: 'fr:load', // (accountId) -> FrState
  remove: 'fr:remove', // (accountId, userIds[]) -> FrState   (unfriend / decline / cancel / unblock)
  accept: 'fr:accept', // (accountId, userId) -> FrState       (accept incoming request)
  event: 'fr:event' // push: FrState
} as const

export interface FrApi {
  load(accountId: string): Promise<FrState>
  remove(accountId: string, userIds: string[]): Promise<FrState>
  accept(accountId: string, userId: string): Promise<FrState>
  onEvent(cb: (s: FrState) => void): () => void
}

export const FR_TABS: FrType[] = ['friend', 'incoming', 'outgoing', 'blocked']
