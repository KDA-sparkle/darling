// Contract for the Command Library module ("Enhanced Command Viewer"). A local
// reference library of bot commands: save them by category, mark favorites, add
// descriptions, search, and (optionally) collect the commands YOU type to build
// the list automatically. Pure reference, it never sends anything.
//
// Ported (scoped to the library + passive collection) from the "Enhanced
// Command Viewer" selfbot script. Command execution, groups/templates, import
// codes and the rate-limit "restart" hack were intentionally dropped.
//
// Passive collection observes your own outgoing messages, so it drives a
// Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. Without collection, the library still works offline.

export type ClibLink = 'offline' | 'connecting' | 'online' | 'error'

export interface ClibAccountRef {
  id: string
  label: string
  username: string | null
}

export interface ClibCommand {
  id: string
  /** The command text, e.g. "!work" or "/daily". */
  command: string
  category: string
  description: string
  favorite: boolean
  uses: number
  lastAt: number | null
  addedAt: number
}

export interface ClibConfig {
  /** Prefix(es) that mark a message as a command to collect, comma-separated. */
  prefixes: string
  /** Default category for newly collected commands. */
  collectCategory: string
}

export interface ClibLog {
  level: 'info' | 'ok' | 'warn' | 'error' | 'done'
  text: string
  at: number
}

export interface ClibState {
  link: ClibLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: ClibAccountRef[]
  collecting: boolean
  config: ClibConfig
  commands: ClibCommand[]
  lastExport: string | null
  logs: ClibLog[]
}

export const CLIB = {
  getState: 'clib:getState',
  setAccount: 'clib:setAccount',
  connect: 'clib:connect',
  disconnect: 'clib:disconnect',
  setCollecting: 'clib:setCollecting',
  setConfig: 'clib:setConfig',
  add: 'clib:add',
  update: 'clib:update',
  remove: 'clib:remove',
  clearAll: 'clib:clearAll',
  export: 'clib:export',
  openFolder: 'clib:openFolder',
  clearLog: 'clib:clearLog',
  event: 'clib:event'
} as const

export const CLIB_DEFAULT_CONFIG: ClibConfig = {
  prefixes: '!, /, .',
  collectCategory: 'Collectées'
}

export interface ClibAddInput {
  command: string
  category?: string
  description?: string
  favorite?: boolean
}

export interface ClibApi {
  getState(): Promise<ClibState>
  setAccount(id: string | null): Promise<ClibState>
  connect(): Promise<ClibState>
  disconnect(): Promise<ClibState>
  setCollecting(on: boolean): Promise<ClibState>
  setConfig(patch: Partial<ClibConfig>): Promise<ClibState>
  add(input: ClibAddInput): Promise<ClibState>
  update(id: string, patch: Partial<ClibCommand>): Promise<ClibState>
  remove(id: string): Promise<ClibState>
  clearAll(): Promise<ClibState>
  export(): Promise<ClibState>
  openFolder(): Promise<ClibState>
  clearLog(): Promise<ClibState>
  onEvent(cb: (s: ClibState) => void): () => void
}
