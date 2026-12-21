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

/**
 * One account's live state for a feature (Phase 3, multi-account). A feature can
 * run on several accounts at once; this is its state on a single account.
 */
export interface SbFeatureAccount {
  accountId: string
  enabled: boolean
  link: SbLink
  tag: string | null
  error: string | null
  activity: SbActivity | null
}

/** A switchable feature wired to the hub. */
export interface SbFeature {
  id: string
  /** i18n key for the display name (e.g. 'mod.reactlogger.name'). */
  nameKey: string
  /** Legacy top-level fields: the SELECTED account's view of this feature. */
  accountId: string | null
  enabled: boolean
  link: SbLink
  tag: string | null
  error: string | null
  /** Per-account activity summary (selected account), if the feature reports one. */
  activity: SbActivity | null
  /**
   * Every account this feature is currently running on (Phase 3). Always
   * includes the selected account when it is enabled there. Lets the panel show
   * "also running on N other accounts" without switching the view.
   */
  accounts: SbFeatureAccount[]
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

// ---- Remote-editable module settings (mobile parity) -----------------------
// A selfbot module may describe a flat set of scalar settings so the phone can
// edit them generically, per account. Labels are French-first with an optional
// English variant (the host does not localize; the phone picks by its language).
// List-shaped config (e.g. a list of responses) uses the 'list' field kind: the
// whole string array is sent on each add/remove (small lists), so SbSettingValue
// includes string[].
export type SbSettingValue = string | number | boolean | string[]

export type SbSettingField =
  | { kind: 'toggle'; key: string; label: string; labelEn?: string; hint?: string; hintEn?: string }
  | {
      kind: 'number'
      key: string
      label: string
      labelEn?: string
      hint?: string
      hintEn?: string
      min: number
      max: number
      step: number
    }
  | {
      kind: 'text'
      key: string
      label: string
      labelEn?: string
      hint?: string
      hintEn?: string
      max?: number
      placeholder?: string
      multiline?: boolean
    }
  | {
      kind: 'select'
      key: string
      label: string
      labelEn?: string
      hint?: string
      hintEn?: string
      options: { value: string; label: string; labelEn?: string }[]
    }
  | {
      kind: 'list'
      key: string
      label: string
      labelEn?: string
      hint?: string
      hintEn?: string
      /** Max characters per item (default 200). */
      itemMax?: number
      /** Max number of items (default 200). */
      maxItems?: number
      placeholder?: string
    }

export interface SbSettingsSnapshot {
  fields: SbSettingField[]
  values: Record<string, SbSettingValue>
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
  /** Turn a feature on/off for a given account (Phase 3: per account). */
  setEnabled(id: string, accountId: string | null, on: boolean): Promise<SbState>
  /** Select which account the panel shows. Other accounts keep running (Phase 3). */
  setActive(accountId: string | null): Promise<SbState>
  /** Connect the active account now (shows its profile card). */
  login(): Promise<SbState>
  /** Release the panel's hold on the active account. */
  logout(): Promise<SbState>
  onEvent(cb: (state: SbState) => void): () => void
}
