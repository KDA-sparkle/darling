// Contract for the Valorant Fetcher module. Looks up Valorant game data (agents,
// weapons, skins, sprays, maps...) from the PUBLIC valorant-api.com. No Discord
// account or token is involved: the main process proxies the HTTP request (to
// avoid CORS) and caches it. Ported from the "Valorant Fetcher" selfbot script.

export type VlCategory =
  | 'agents'
  | 'weapons'
  | 'skins'
  | 'sprays'
  | 'buddies'
  | 'maps'
  | 'gamemodes'
  | 'bundles'
  | 'playercards'
  | 'currencies'
  | 'version'

export const VL_CATEGORIES: VlCategory[] = [
  'agents',
  'weapons',
  'skins',
  'sprays',
  'buddies',
  'maps',
  'gamemodes',
  'bundles',
  'playercards',
  'currencies',
  'version'
]

export interface VlItem {
  id: string
  name: string
  image: string | null
  desc: string
  tags: string[]
}

export interface VlResult {
  items: VlItem[]
  error: string | null
}

export const VL = {
  fetch: 'vl:fetch'
} as const

export interface VlApi {
  fetch(category: VlCategory, query: string): Promise<VlResult>
}
