// Contract for the AFK auto-reply module. Connects ONE selfbot account and,
// while AFK is on, replies to DMs (and optionally mentions) with a random line
// from a pool, with a per-user cooldown, an optional status change and an
// optional webhook log. Merges the two source AFK scripts.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Treated as the user's OWN account.

export type AfkLink = 'offline' | 'connecting' | 'online' | 'error'
export type AfkStatus = 'online' | 'idle' | 'dnd' | 'invisible'

export interface AfkLog {
  author: string
  content: string
  replied: boolean
  at: number
}

export interface AfkAccountRef {
  id: string
  label: string
  username: string | null
}

export interface AfkConfig {
  responses: string[]
  subtext: string
  /** Reply in DMs only; if false, also reply to mentions in servers. */
  dmOnly: boolean
  cooldownMinutes: number
  /** Delete the auto-reply after N minutes (0 = keep). */
  deleteAfterMinutes: number
  afkStatus: AfkStatus
  returnStatus: AfkStatus
  webhookEnabled: boolean
  webhookUrl: string
}

export interface AfkState {
  link: AfkLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: AfkAccountRef[]
  enabled: boolean
  config: AfkConfig
  repliedCount: number
  logs: AfkLog[]
}

export const AFK = {
  getState: 'afk:getState',
  setAccount: 'afk:setAccount',
  connect: 'afk:connect',
  disconnect: 'afk:disconnect',
  setEnabled: 'afk:setEnabled',
  setConfig: 'afk:setConfig',
  clearLog: 'afk:clearLog',
  event: 'afk:event'
} as const

export const AFK_DEFAULT_CONFIG: AfkConfig = {
  responses: ['Je suis AFK pour le moment, je reviens vite !', 'Pas là tout de suite, à plus 💤'],
  subtext: 'message automatique',
  dmOnly: true,
  cooldownMinutes: 10,
  deleteAfterMinutes: 0,
  afkStatus: 'idle',
  returnStatus: 'online',
  webhookEnabled: false,
  webhookUrl: ''
}

/** The example texts in the English app (the default ones above are French). */
export const AFK_EXAMPLES_EN: Pick<AfkConfig, 'responses' | 'subtext'> = {
  responses: ['I am AFK right now, back soon!', 'Not around at the moment, later 💤'],
  subtext: 'automatic message'
}

export interface AfkApi {
  getState(): Promise<AfkState>
  setAccount(id: string | null): Promise<AfkState>
  connect(): Promise<AfkState>
  disconnect(): Promise<AfkState>
  setEnabled(on: boolean): Promise<AfkState>
  setConfig(patch: Partial<AfkConfig>): Promise<AfkState>
  clearLog(): Promise<AfkState>
  onEvent(cb: (s: AfkState) => void): () => void
}
