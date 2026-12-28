// App identity / admin ("A propos de moi").
//
// A distributed Darling install talks to a tiny Cloudflare Worker (the "registry")
// that we own. It NEVER sends Discord tokens or selfbot accounts: only an anonymous
// install id for presence, and, if the user clicks "Se connecter avec Discord",
// their base profile (id, pseudo, avatar, banner) obtained through the standard
// OAuth2 `identify` scope. The host stays the owner of everything.

// Base URL of the registry Worker (serverless, we host it on Cloudflare).
export const IDENTITY_BACKEND_URL = 'https://darling-registry.dark-cloud-e3fd.workers.dev'

/** The user's public profile as the registry returns it. */
export interface Identity {
  linked: boolean
  owner: boolean
  discordId: string | null
  username: string | null
  globalName: string | null
  avatar: string | null // Discord avatar hash
  banner: string | null // Discord banner hash
  badges: string[]
  roles: string[]
  since: number | null // first time the account linked (ms epoch)
  totalMs: number // total time spent in the app, all sessions combined
  anonName: string | null // random public name used in the leaderboard
  sbCount: number // number of selfbot accounts in the vault
  botCount: number // number of real bots in the vault
  bio: string | null // user-set short bio (moderated server-side)
  bioAt: number | null // when the bio was last changed (ms epoch)
}

export function emptyIdentity(): Identity {
  return {
    linked: false,
    owner: false,
    discordId: null,
    username: null,
    globalName: null,
    avatar: null,
    banner: null,
    badges: [],
    roles: [],
    since: null,
    totalMs: 0,
    anonName: null,
    sbCount: 0,
    botCount: 0,
    bio: null,
    bioAt: null
  }
}

/** Max bio length, mirrored from the registry's own limit. */
export const BIO_MAX = 160

/** The five public leaderboards the app can ask for. */
export const LEADER_CATEGORIES = ['time', 'bots', 'selfbots', 'quests', 'oldest'] as const
export type LeaderCategory = (typeof LEADER_CATEGORIES)[number]

/** Public, anonymous leaderboard row (random name, no real identity). */
export interface LeaderRow {
  anonName: string
  totalMs: number
  sbCount: number
  botCount: number
  questCount: number
  since: number | null
}

/** Public counters, readable by everyone (no identities). */
export interface PublicStats {
  online: number
  installs: number
}

/** Aggregate numbers, only readable by an owner. */
export interface AdminStats {
  installs: number
  online: number
  linkedUsers: number
  versions: Record<string, number>
  oses: Record<string, number>
}

/** One linked account, as the admin dashboard lists it. */
export interface AdminUser {
  id: string
  username: string | null
  globalName: string | null
  avatar: string | null
  banner: string | null
  badges: string[]
  roles: string[]
  firstSeen?: number
  lastSeen?: number
  usageMs?: number
  anonName?: string
  bio?: string | null
  bioAt?: number | null
}

/** One past bio value kept for moderation review. */
export interface BioLogEntry {
  bio: string
  at: number | null
}

/** A profile shown in the owner's moderation review feed. */
export interface ProfileReview {
  id: string
  username: string | null
  globalName: string | null
  avatar: string | null
  bio: string
  bioAt: number | null
  bioLog: BioLogEntry[]
}

export const BAN_KINDS = ['discord', 'install', 'ip', 'hwid'] as const
export type BanKind = (typeof BAN_KINDS)[number]
export interface BanEntry {
  reason: string | null
  at: number
}
export type Banlist = Record<BanKind, Record<string, BanEntry>>
export function emptyBanlist(): Banlist {
  return { discord: {}, install: {}, ip: {}, hwid: {} }
}

export interface IdState {
  enabled: boolean // presence / telemetry on (user-facing switch)
  installId: string | null
  identity: Identity
  pairing: boolean // a login is in progress
  error: string | null
  /** The last heartbeat got no answer: `identity` is the last known profile, if any. */
  offline: boolean
  banned: boolean // the registry refused this install/account/ip/device
  banReason: string | null
  /** Admin status as last confirmed by the server (holds on an offline start). */
  ownerKnown: boolean
  /** Signed out here, but the server has not confirmed it yet. */
  logoutPending: boolean
}

export const ID = {
  getState: 'id:getState',
  setEnabled: 'id:setEnabled',
  login: 'id:login',
  logout: 'id:logout',
  refresh: 'id:refresh',
  adminStats: 'id:adminStats',
  adminUsers: 'id:adminUsers',
  adminSearch: 'id:adminSearch',
  adminBadge: 'id:adminBadge',
  adminRole: 'id:adminRole',
  adminBan: 'id:adminBan',
  adminUnban: 'id:adminUnban',
  adminBanlist: 'id:adminBanlist',
  adminProfiles: 'id:adminProfiles',
  setProfile: 'id:setProfile',
  publicStats: 'id:publicStats',
  leaderboard: 'id:leaderboard',
  event: 'id:event'
} as const

export interface IdApi {
  getState(): Promise<IdState>
  setEnabled(on: boolean): Promise<void>
  login(): Promise<{ ok: boolean; error?: string }>
  logout(): Promise<void>
  refresh(): Promise<void>
  adminStats(): Promise<AdminStats | null>
  adminUsers(): Promise<AdminUser[]>
  adminSearch(query: string): Promise<AdminUser[]>
  adminBadge(discordId: string, badge: string, action: 'add' | 'remove'): Promise<{ ok: boolean; badges?: string[] }>
  adminRole(discordId: string, role: string, action: 'add' | 'remove'): Promise<{ ok: boolean; roles?: string[] }>
  adminBan(kind: BanKind, value: string, reason?: string): Promise<{ ok: boolean; error?: string }>
  adminUnban(kind: BanKind, value: string): Promise<{ ok: boolean; error?: string }>
  adminBanlist(): Promise<Banlist>
  adminProfiles(): Promise<ProfileReview[]>
  setProfile(bio: string): Promise<{ ok: boolean; error?: string; bio?: string | null }>
  publicStats(): Promise<PublicStats | null>
  leaderboard(by: LeaderCategory): Promise<LeaderRow[]>
  onEvent(cb: (s: IdState) => void): () => void
}

/** Discord CDN helpers (public URLs, safe to load in an <img>). */
export function avatarUrl(id: string, hash: string | null, size = 128): string | null {
  if (!hash) return null
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/avatars/${id}/${hash}.${ext}?size=${size}`
}

export function bannerUrl(id: string, hash: string | null, size = 600): string | null {
  if (!hash) return null
  const ext = hash.startsWith('a_') ? 'gif' : 'png'
  return `https://cdn.discordapp.com/banners/${id}/${hash}.${ext}?size=${size}`
}

/** Default avatar for an account with no custom pfp (Discord's 6 blurples). */
export function defaultAvatarUrl(id: string): string {
  // New username system: (id >> 22) % 6
  let idx = 0
  try {
    idx = Number((BigInt(id) >> 22n) % 6n)
  } catch {
    idx = 0
  }
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`
}
