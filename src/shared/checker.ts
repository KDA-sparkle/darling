// Contract for the Discord Checker module — tests whether Discord usernames are
// still available by probing the register endpoint and reading the validation
// error. This hammers discord.com/api/.../auth/register, which is aggressive
// toward Discord's ToS, so the UI shows a clear warning. It does NOT use the
// user's own account/token (no selfbot), hence needsToken:false.

export type CkStatus = 'dispo' | 'pris' | 'invalide' | 'erreur'

export interface CkHit {
  username: string
  status: CkStatus
  at: number
}

export interface CkState {
  running: boolean
  checked: number
  availableCount: number
  takenCount: number
  errorCount: number
  // The good ones (kept whole so export works; UI may cap display).
  available: string[]
  // Rolling feed of the most recent probes.
  recent: CkHit[]
  proxyCount: number
  useProxy: boolean
  lastUsername: string | null
}

export type CkMode = 'list' | 'random'

export interface CkStartOpts {
  mode: CkMode
  // mode 'list': newline/space separated usernames to test.
  usernames?: string
  // mode 'random': sample this many random usernames of this length.
  length?: number
  count?: number
  // Delay between probes (ms). Lower = faster but more likely to get blocked.
  delayMs?: number
  useProxy?: boolean
}

export const CK = {
  getState: 'ck:getState',
  start: 'ck:start',
  stop: 'ck:stop',
  clear: 'ck:clear',
  setProxies: 'ck:setProxies',
  exportAvailable: 'ck:export',
  event: 'ck:event'
} as const

export interface CkApi {
  getState(): Promise<CkState>
  start(opts: CkStartOpts): Promise<CkState>
  stop(): Promise<CkState>
  clear(): Promise<CkState>
  setProxies(text: string): Promise<CkState>
  exportAvailable(): Promise<{ ok: boolean; path?: string; count?: number }>
  onEvent(cb: (s: CkState) => void): () => void
}

export const CK_CHARSET = 'abcdefghijklmnopqrstuvwxyz0123456789'
