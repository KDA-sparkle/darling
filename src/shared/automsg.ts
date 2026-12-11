// Contract for the Auto Message Sender module. Connects ONE selfbot account and
// repeats a message into a channel on a fixed interval. Each task has its own
// id so you can start/stop them independently.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type AmLink = 'offline' | 'connecting' | 'online' | 'error'

export interface AmLog {
  text: string
  at: number
  level: string
}

export interface AmAccountRef {
  id: string
  label: string
  username: string | null
}

export interface AmTask {
  id: string
  channelId: string
  message: string
  intervalSeconds: number
  running: boolean
  /** Count of messages sent this session. */
  sent: number
  /** Last error for this task, if any. */
  error: string | null
}

export interface AmNewTask {
  channelId: string
  message: string
  intervalSeconds: number
}

export interface AmState {
  link: AmLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: AmAccountRef[]
  tasks: AmTask[]
  logs: AmLog[]
}

export const AM = {
  getState: 'am:getState',
  setAccount: 'am:setAccount',
  connect: 'am:connect',
  disconnect: 'am:disconnect',
  addTask: 'am:addTask',
  removeTask: 'am:removeTask',
  startTask: 'am:startTask',
  stopTask: 'am:stopTask',
  stopAll: 'am:stopAll',
  clearLog: 'am:clearLog',
  event: 'am:event'
} as const

export interface AmApi {
  getState(): Promise<AmState>
  setAccount(id: string | null): Promise<AmState>
  connect(): Promise<AmState>
  disconnect(): Promise<AmState>
  addTask(task: AmNewTask): Promise<AmState>
  removeTask(id: string): Promise<AmState>
  startTask(id: string): Promise<AmState>
  stopTask(id: string): Promise<AmState>
  stopAll(): Promise<AmState>
  clearLog(): Promise<AmState>
  onEvent(cb: (s: AmState) => void): () => void
}
