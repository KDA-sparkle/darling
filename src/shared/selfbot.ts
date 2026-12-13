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

/** The active account's live connection (the hub shows one account at a time). */
export interface SbActive {
  accountId: string
  label: string
  tag: string | null
  link: SbLink
  error: string | null
  /** Feature ids currently holding this connection open (plus the panel). */
  users: string[]
  /** Live profile, present once online. */
  profile: SbProfile | null
}

/**
 * A compact, per-account activity summary a feature may report to the hub so
 * the panel can show what each script has done on the active account (hub
 * rework, Phase 2 / T2.4). Optional: a feature that reports none shows no
 * counter.
 */
export interface SbActivity {
  /** Primary counter value for the active account. */
  count: number
  /** i18n key labeling the counter, e.g. 'gw.joined'. */
  labelKey: string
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
  /** Per-account activity summary, if the feature reports one. */
  activity: SbActivity | null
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
  /** The single account the hub is pointed at. */
  activeAccountId: string | null
  /** Live connection for the active account (null when none yet). */
  active: SbActive | null
  /** The panel is holding the active account connected (for the profile card). */
  loggedIn: boolean
  features: SbFeature[]
  catalog: SbCatalogItem[]
}

export const SB = {
  getState: 'sb:getState',
  setEnabled: 'sb:setEnabled',
  setActive: 'sb:setActive',
  login: 'sb:login',
  logout: 'sb:logout',
  event: 'sb:event'
} as const

export interface SbApi {
  getState(): Promise<SbState>
  setEnabled(id: string, on: boolean): Promise<SbState>
  /** Point the hub at another vault account (moves running scripts to it). */
  setActive(accountId: string | null): Promise<SbState>
  /** Connect the active account now (shows its profile card). */
  login(): Promise<SbState>
  /** Release the panel's hold on the active account. */
  logout(): Promise<SbState>
  onEvent(cb: (state: SbState) => void): () => void
}
