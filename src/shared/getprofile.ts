// Contract for the Get Profile module. Connects ONE selfbot account and renders
// a user's profile popout as a PNG card (banner, avatar, name, badges, bio, theme
// colours, member-since), drawn in an offscreen window and saved to disk.
//
// Drives a Discord *user* token through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true. The profile is fetched over REST with the account token.
// Faithful note vs the Nighty original: static PNG only (no animated GIF/WebM).

export type PfLink = 'offline' | 'connecting' | 'online' | 'error'

export interface PfLog {
  text: string
  at: number
  level: string
}

export interface PfAccountRef {
  id: string
  label: string
  username: string | null
}

export interface PfConfig {
  showBanner: boolean
  showBadges: boolean
  showBio: boolean
  showDates: boolean
}

export interface PfResult {
  userId: string
  username: string | null
  /** data: URI of the rendered PNG, for preview in the page. */
  dataUrl: string
  /** Absolute path of the saved PNG on disk. */
  filePath: string
  width: number
  height: number
}

export interface PfState {
  link: PfLink
  tag: string | null
  error: string | null
  accountId: string | null
  accounts: PfAccountRef[]
  config: PfConfig
  result: PfResult | null
  rendering: boolean
  logs: PfLog[]
}

export const PF = {
  getState: 'pf:getState',
  setAccount: 'pf:setAccount',
  setConfig: 'pf:setConfig',
  connect: 'pf:connect',
  disconnect: 'pf:disconnect',
  render: 'pf:render',
  reveal: 'pf:reveal',
  clearLog: 'pf:clearLog',
  event: 'pf:event'
} as const

export interface PfApi {
  getState(): Promise<PfState>
  setAccount(id: string | null): Promise<PfState>
  setConfig(patch: Partial<PfConfig>): Promise<PfState>
  connect(): Promise<PfState>
  disconnect(): Promise<PfState>
  render(userId: string): Promise<{ ok: boolean; error?: string }>
  /** Open the last rendered PNG's folder in the OS file manager. */
  reveal(): Promise<{ ok: boolean }>
  clearLog(): Promise<PfState>
  onEvent(cb: (s: PfState) => void): () => void
}
