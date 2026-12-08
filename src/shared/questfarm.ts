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

export interface QfState {
  hasToken: boolean
  user: string | null
  running: boolean
  dryRun: boolean
  stats: QfStats
  quests: QfQuest[]
  logs: QfLog[]
}

export interface QfStartOptions {
  vaultId?: string
  token?: string
  dryRun?: boolean
  intervalMs?: number
}

export const QF2 = {
  getState: 'qf:getState',
  useToken: 'qf:useToken',
  forget: 'qf:forget',
  scan: 'qf:scan',
  start: 'qf:start',
  stop: 'qf:stop',
  event: 'qf:event'
} as const

export type QfEvent =
  | { kind: 'log'; log: QfLog }
  | { kind: 'quests'; quests: QfQuest[] }
  | { kind: 'stats'; stats: QfStats }
  | { kind: 'state'; running: boolean }

export interface QuestFarmApi {
  getState(): Promise<QfState>
  /** Validate a token (from the vault or pasted) and keep it in memory for this module. */
  useToken(opts: { vaultId?: string; token?: string }): Promise<{ ok: boolean; user?: string; error?: string }>
  forget(): Promise<QfState>
  scan(): Promise<QfQuest[]>
  start(opts: QfStartOptions): Promise<{ ok: boolean; error?: string }>
  stop(): Promise<void>
  onEvent(cb: (e: QfEvent) => void): () => void
}
