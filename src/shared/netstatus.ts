// Contract for the Internet Status Checker module. Pings a host / domain / IP and
// reports whether it answers, plus the raw ping output. Runs the OS `ping` with
// fixed arguments (no shell) → no Discord token needed, needsToken:false.

export interface NsLog {
  text: string
  at: number
  level: string
}

export interface NsResult {
  target: string
  alive: boolean
  avgMs: number | null
  output: string
}

export interface NsState {
  pinging: boolean
  result: NsResult | null
  logs: NsLog[]
}

export const NS = {
  getState: 'ns:getState',
  ping: 'ns:ping',
  clearLog: 'ns:clearLog',
  event: 'ns:event'
} as const

export interface NsApi {
  getState(): Promise<NsState>
  ping(target: string): Promise<{ ok: boolean; error?: string }>
  clearLog(): Promise<NsState>
  onEvent(cb: (s: NsState) => void): () => void
}
