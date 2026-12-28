// Contract for the Auto-Bump module (selfbot, uses the Discord user token).

export interface AbTask {
  id: string
  name: string
  guildId: string
  guildName: string
  guildIcon: string | null
  channelId: string
  channelName: string
  botId: string
  botName: string
  command: string
  intervalMinutes: number
  jitterMinutes: number
  activeFrom: string
  activeTo: string
  /** Days of the week the task may run (0=Sunday..6=Saturday). Empty = every day. */
  activeDays: number[]
  enabled: boolean
  nextAt: number | null
  lastAt: number | null
  count: number
  lastResult: string
}

export type AbLink = 'offline' | 'connecting' | 'online' | 'error'
export interface AbAccountRef {
  id: string
  label: string
  username: string | null
}
export interface AbUser {
  tag: string
  avatar: string | null
}
export interface AbGuild {
  id: string
  name: string
  icon: string | null
}
export interface AbChannel {
  id: string
  name: string
  category: string | null
}
export interface AbCommand {
  botId: string
  botName: string
  command: string
  description: string
}
export interface AbLog {
  taskId?: string | null
  level: string
  text: string
  task: string | null
  at: number
}

export interface AbState {
  link: AbLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: AbAccountRef[]
  user: AbUser | null
  connected: boolean
  tasks: AbTask[]
  logs: AbLog[]
}

export const AB = {
  getState: 'ab:getState',
  setAccount: 'ab:setAccount',
  connect: 'ab:connect',
  disconnect: 'ab:disconnect',
  guilds: 'ab:guilds',
  channels: 'ab:channels',
  commands: 'ab:commands',
  saveTask: 'ab:saveTask',
  removeTask: 'ab:removeTask',
  startTask: 'ab:startTask',
  stopTask: 'ab:stopTask',
  bumpNow: 'ab:bumpNow',
  log: 'ab:log',
  tasks: 'ab:tasks',
  event: 'ab:event'
} as const

export interface AutoBumpApi {
  getState(): Promise<AbState>
  setAccount(id: string | null): Promise<AbState>
  connect(): Promise<AbState>
  disconnect(): Promise<AbState>
  guilds(): Promise<AbGuild[]>
  channels(guildId: string): Promise<AbChannel[]>
  commands(channelId: string): Promise<AbCommand[]>
  saveTask(data: Partial<AbTask>): Promise<AbTask>
  removeTask(id: string): Promise<void>
  startTask(id: string): Promise<void>
  stopTask(id: string): Promise<void>
  bumpNow(id: string): Promise<void>
  onLog(cb: (log: AbLog) => void): () => void
  onTasks(cb: (tasks: AbTask[]) => void): () => void
  onEvent(cb: (state: AbState) => void): () => void
}
