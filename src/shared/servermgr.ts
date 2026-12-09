// Contract for the Server Manager module — lists the guilds a selfbot account
// is in (with join date + member count), and bulk-leaves selected ones. Drives
// a Discord *user* token through discord.js-selfbot-v13 (against Discord's ToS,
// ban risk) → needsToken:true. Treated as the user's OWN account.

export type SmLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SmGuild {
  id: string
  name: string
  icon: string | null // full CDN URL or null
  memberCount: number | null
  joinedAt: number | null // epoch ms
  owner: boolean
}

export interface SmState {
  accountId: string | null
  link: SmLink
  error: string | null
  tag: string | null
  guilds: SmGuild[]
}

export const SM = {
  connect: 'sm:connect', // (accountId) -> SmState
  refresh: 'sm:refresh', // (accountId) -> SmState
  leave: 'sm:leave', // (accountId, guildIds[]) -> SmState
  disconnect: 'sm:disconnect', // (accountId) -> void
  event: 'sm:event' // push: SmState
} as const

export interface SmApi {
  connect(accountId: string): Promise<SmState>
  refresh(accountId: string): Promise<SmState>
  leave(accountId: string, guildIds: string[]): Promise<SmState>
  disconnect(accountId: string): Promise<void>
  onEvent(cb: (s: SmState) => void): () => void
}
