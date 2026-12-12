// Shared contract for the Selfbot panel: one control surface for the whole
// selfbot. It shows the live shared connections (one login per account, opened
// by the hub) and the features that can run on them, each with its own account
// and an on/off switch. Features keep their own page for detailed config.

export type SbLink = 'offline' | 'connecting' | 'online' | 'error'

export interface SbAccountRef {
  id: string
  label: string
  username: string | null
}

/** Best-effort live profile of a connected account. */
export interface SbProfile {
  tag: string | null
  username: string | null
  id: string | null
  avatarUrl: string | null
  /** Discord premiumType: 0 none, 1 classic, 2 nitro, 3 basic. */
  nitro: number
  guilds: number
  friends: number
}

/** A live shared connection, as the hub reports it. */
export interface SbConnection {
  accountId: string
  label: string
  tag: string | null
  link: SbLink
  error: string | null
  /** Feature ids currently holding this connection open. */
  users: string[]
  /** Live profile, present once online. */
  profile: SbProfile | null
}

/** A switchable feature wired to the hub. */
export interface SbFeature {
  id: string
  /** i18n key for the display name (e.g. 'mod.reactlogger.name'). */
  nameKey: string
  accountId: string | null
  enabled: boolean
  link: SbLink
  tag: string | null
  error: string | null
}

/** A token script not yet wired into the hub: listed so every token script is
 *  visible here, with a link to open its own page. */
export interface SbCatalogItem {
  id: string
  nameKey: string
  descKey: string
  icon: string
}

export interface SbState {
  accounts: SbAccountRef[]
  connections: SbConnection[]
  features: SbFeature[]
  catalog: SbCatalogItem[]
}

export const SB = {
  getState: 'sb:getState',
  setEnabled: 'sb:setEnabled',
  setAccount: 'sb:setAccount',
  event: 'sb:event'
} as const

export interface SbApi {
  getState(): Promise<SbState>
  setEnabled(id: string, on: boolean): Promise<SbState>
  setAccount(id: string, accountId: string | null): Promise<SbState>
  onEvent(cb: (state: SbState) => void): () => void
}
