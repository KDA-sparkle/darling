// Contract for the Account Cleaner module. Connects ONE selfbot account and can
// bulk remove all friends, leave all servers, leave all group DMs, or delete
// all your own recent messages. DESTRUCTIVE and irreversible.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account, acting only on itself.

export type ClLink = 'offline' | 'connecting' | 'online' | 'error'
export type ClTask = 'friends' | 'servers' | 'groups' | 'messages'

export interface ClLog {
  text: string
  at: number
  level: string
}

export interface ClAccountRef {
  id: string
  label: string
  username: string | null
}

export interface ClProgress {
  running: boolean
  done: number
  failed: number
  total: number
  note: string
}

export interface ClState {
  link: ClLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: ClAccountRef[]
  progress: Record<ClTask, ClProgress>
  logs: ClLog[]
}

export const CL = {
  getState: 'cl:getState',
  setAccount: 'cl:setAccount',
  connect: 'cl:connect',
  disconnect: 'cl:disconnect',
  run: 'cl:run',
  stop: 'cl:stop',
  clearLog: 'cl:clearLog',
  event: 'cl:event'
} as const

export const CL_TASKS: ClTask[] = ['friends', 'servers', 'groups', 'messages']

export function clEmptyProgress(): Record<ClTask, ClProgress> {
  const one = (): ClProgress => ({ running: false, done: 0, failed: 0, total: 0, note: '' })
  return { friends: one(), servers: one(), groups: one(), messages: one() }
}

export interface ClApi {
  getState(): Promise<ClState>
  setAccount(id: string | null): Promise<ClState>
  connect(): Promise<ClState>
  disconnect(): Promise<ClState>
  /** Start a cleaning task. */
  run(task: ClTask): Promise<ClState>
  /** Stop a running task. */
  stop(task: ClTask): Promise<ClState>
  clearLog(): Promise<ClState>
  onEvent(cb: (s: ClState) => void): () => void
}
