// Contract for the Speedtest module. Measures ping, jitter, download and upload
// speed against Cloudflare's open speed endpoints (speed.cloudflare.com). Pure
// HTTP from the main process, no Discord token needed → needsToken:false.

export interface SpdLog {
  text: string
  at: number
  level: string
}

export interface SpdResult {
  pingMs: number | null
  jitterMs: number | null
  downMbps: number | null
  upMbps: number | null
  server: string | null
  at: number
}

export type SpdPhase = 'idle' | 'ping' | 'download' | 'upload' | 'done'

export interface SpdState {
  testing: boolean
  phase: SpdPhase
  result: SpdResult | null
  logs: SpdLog[]
}

export const SPD = {
  getState: 'spd:getState',
  run: 'spd:run',
  cancel: 'spd:cancel',
  clearLog: 'spd:clearLog',
  event: 'spd:event'
} as const

export interface SpdApi {
  getState(): Promise<SpdState>
  run(): Promise<{ ok: boolean; error?: string }>
  cancel(): Promise<SpdState>
  clearLog(): Promise<SpdState>
  onEvent(cb: (s: SpdState) => void): () => void
}
