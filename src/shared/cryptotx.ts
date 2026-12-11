// Contract for the Crypto TX Checker module. Looks up a transaction hash on
// BTC, BCH, ETH, LTC, DOGE, DASH (via BlockCypher, needs a free API token) and
// on Solana (via the public mainnet RPC, no token). No Discord account needed.

export interface CxLog {
  text: string
  at: number
  level: string
}

export interface CxResult {
  coin: string
  status: string
  from: string
  amount: string
}

export interface CxState {
  /** Whether a BlockCypher token is saved (the token itself is never sent to the UI). */
  hasToken: boolean
  result: CxResult | null
  checking: boolean
  logs: CxLog[]
}

export const CX = {
  getState: 'cx:getState',
  setToken: 'cx:setToken',
  check: 'cx:check',
  clearLog: 'cx:clearLog',
  event: 'cx:event'
} as const

export interface CxApi {
  getState(): Promise<CxState>
  /** Save (or clear, with '') the BlockCypher API token. */
  setToken(token: string): Promise<CxState>
  /** Look up a transaction by hash across the supported chains. */
  check(txid: string): Promise<{ ok: boolean; error?: string; result?: CxResult }>
  clearLog(): Promise<CxState>
  onEvent(cb: (s: CxState) => void): () => void
}
