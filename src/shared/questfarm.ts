// Contract for the Quest Farm module (selfbot — uses the Discord user token).

export interface QfTask {
  type: string
  target: number
  progress: number
  supported: boolean
  appId: string | null
}

export interface QfQuest {
  id: string
  name: string
  expires: string | null
  tasks: QfTask[]
  subtitle: string | null
  kind: 'video' | 'play'
  hero: string | null
  tile: string | null
  reward: string | null
  orbs: number
  completed: boolean
  claimed: boolean
  enrolled: boolean
}

export interface QfStats {
  found: number
  completed: number
  claimed: number
  credits: number
}

export interface QfLog {
  level: string
  msg: string
  at: number
}

/** An application the account has granted OAuth2 access to. */
export interface QfOAuthApp {
  id: string
  appId: string | null
  name: string
  icon: string | null
  scopes: string[]
}

/** A persisted record of a claimed quest (survives restarts). */
export interface QfJournalEntry {
  id: string
  name: string
  reward: string | null
  orbs: number
  at: number
}

export interface QfState {
  hasToken: boolean
  user: string | null
  running: boolean
  dryRun: boolean
  achievementBypass: boolean
  /** Whether the connected account has a cf_clearance cookie bound (anti-flag). */
  hasCookie: boolean
  /** True while connected via a saved vault account (cookie can be bound). */
  canBindCookie: boolean
  stats: QfStats
  quests: QfQuest[]
  logs: QfLog[]
}

export interface QfStartOptions {
  vaultId?: string
  token?: string
  dryRun?: boolean
  achievementBypass?: boolean
  intervalMs?: number
}

export const QF2 = {
  getState: 'qf:getState',
  useToken: 'qf:useToken',
  forget: 'qf:forget',
  scan: 'qf:scan',
  start: 'qf:start',
  stop: 'qf:stop',
  oauthList: 'qf:oauthList',
  oauthRevoke: 'qf:oauthRevoke',
  setCookie: 'qf:setCookie',
  autoCookie: 'qf:autoCookie',
  journal: 'qf:journal',
  clearJournal: 'qf:clearJournal',
  event: 'qf:event'
} as const

export type QfEvent =
  | { kind: 'log'; log: QfLog }
  | { kind: 'quests'; quests: QfQuest[] }
  | { kind: 'stats'; stats: QfStats }
  | { kind: 'state'; running: boolean }
  | { kind: 'claim'; entry: QfJournalEntry }

export interface QuestFarmApi {
  getState(): Promise<QfState>
  /** Validate a token (from the vault or pasted) and keep it in memory for this module. */
  useToken(opts: { vaultId?: string; token?: string }): Promise<{ ok: boolean; user?: string; error?: string }>
  forget(): Promise<QfState>
  scan(): Promise<QfQuest[]>
  start(opts: QfStartOptions): Promise<{ ok: boolean; error?: string }>
  stop(): Promise<void>
  /** Applications the account has authorized over OAuth2. */
  oauthList(): Promise<QfOAuthApp[]>
  /** Revoke one OAuth2 grant by its id; returns the refreshed list. */
  oauthRevoke(id: string): Promise<QfOAuthApp[]>
  /** Bind this account's cf_clearance cookie (from a logged-in browser) to reduce anti-automation flagging. */
  setCookie(cookie: string): Promise<QfState>
  /** Auto-acquire the cf_clearance cookie in a hidden window (no manual step). */
  autoCookie(): Promise<QfState>
  /** The persisted claimed-quests journal, newest first. */
  journal(): Promise<QfJournalEntry[]>
  /** Wipe the journal. */
  clearJournal(): Promise<QfJournalEntry[]>
  onEvent(cb: (e: QfEvent) => void): () => void
}
