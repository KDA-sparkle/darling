// Contract for the Payment Info module. Stores your payment handles (PayPal,
// CashApp, Litecoin, Venmo) and shows a ready-to-paste instructions block. Pure
// local config, no Discord token → needsToken:false.

export interface PayConfig {
  paypal: string
  cashapp: string
  litecoin: string
  venmo: string
}

export interface PayState {
  config: PayConfig
}

export const PAY = {
  getState: 'pay:getState',
  setConfig: 'pay:setConfig',
  event: 'pay:event'
} as const

export interface PayApi {
  getState(): Promise<PayState>
  setConfig(patch: Partial<PayConfig>): Promise<PayState>
  onEvent(cb: (s: PayState) => void): () => void
}
