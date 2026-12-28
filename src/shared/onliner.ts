// Contract for the Token Onliner module, logs a batch of selfbot tokens in,
// applies a (randomised) profile to each (display name, About Me, pronouns,
// avatar, activity) and keeps them connected so the accounts show as online.
//
// This drives Discord *user* tokens through discord.js-selfbot-v13, which is
// against Discord's ToS (ban risk) → needsToken:true, token warning shown.
// Treated as the user's OWN accounts.

export type OnLink = 'online' | 'connecting' | 'offline' | 'error'
export type OnStatus = 'online' | 'idle' | 'dnd' | 'invisible'
export type OnActivityType = 'PLAYING' | 'LISTENING' | 'WATCHING' | 'COMPETING' | 'STREAMING'
export type OnPronouns = '' | 'he/him' | 'she/her' | 'they/them' | 'random'

export interface OnAccount {
  id: string
  tag: string | null
  avatar: string | null
  link: OnLink
  error: string | null
  /** Its saved token cannot be decrypted on this PC. */
  unreadable?: boolean
}

export interface OnProfile {
  // Newline-separated pools; one entry is picked at random per account.
  names: string
  bios: string
  activities: string
  status: OnStatus
  activityType: OnActivityType
  pronouns: OnPronouns
  // Absolute paths to local images; one is picked at random per account.
  avatarPaths: string[]
}

export interface OnLog {
  level: string
  text: string
  tag: string | null
  at: number
}

export interface OnState {
  encryptionOk: boolean
  running: boolean
  accounts: OnAccount[]
  count: number
  profile: OnProfile
  logs: OnLog[]
}

export const ON = {
  getState: 'on:getState',
  addTokens: 'on:addTokens',
  removeAccount: 'on:removeAccount',
  setProfile: 'on:setProfile',
  pickAvatars: 'on:pickAvatars',
  start: 'on:start',
  stop: 'on:stop',
  applyAll: 'on:applyAll',
  clearLogs: 'on:clearLogs',
  event: 'on:event'
} as const

export interface OnApi {
  getState(): Promise<OnState>
  addTokens(text: string): Promise<{ ok: boolean; added: number }>
  removeAccount(id: string): Promise<OnState>
  setProfile(profile: Partial<OnProfile>): Promise<OnState>
  pickAvatars(): Promise<string[]>
  start(): Promise<OnState>
  stop(): Promise<OnState>
  applyAll(): Promise<OnState>
  clearLogs(): Promise<OnState>
  onEvent(cb: (s: OnState) => void): () => void
}

export const ON_DEFAULT_PROFILE: OnProfile = {
  names: '',
  bios: '',
  activities: '',
  status: 'online',
  activityType: 'PLAYING',
  pronouns: '',
  avatarPaths: []
}
