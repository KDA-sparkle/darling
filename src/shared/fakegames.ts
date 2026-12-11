// Types shared by the Fake Games module (main + renderer). This module is a
// fresh TypeScript rewrite of the PowerShell original: it launches real .exe
// files named after detectable games so Discord reports "Playing <game>".

export interface GameEntry {
  id: string
  name: string
  /** Windows executable path Discord matches, e.g. "win64\\game-shipping.exe". */
  exePath: string
  iconHash: string
  /** Derived CDN icon url, or null. */
  iconUrl: string | null
}

export interface RunningGame {
  id: string
  name: string
  exePath: string
  iconUrl: string | null
  startedAt: number
  /** "manual" or "quest"; a quest run auto-stops at questEndsAt. */
  kind: 'manual' | 'quest'
  questEndsAt: number | null
}

export interface CatalogInfo {
  count: number
  loadedAt: number | null
  source: 'network' | 'cache' | 'none'
  error: string | null
  loading: boolean
}

export interface FakeGamesState {
  catalog: CatalogInfo
  running: RunningGame[]
  favorites: string[]
  /** Favorite games resolved from the catalog (name + icon), for quick launch. */
  favoriteGames: GameEntry[]
  stubAvailable: boolean
}

export const FG = {
  getState: 'fakegames:getState',
  search: 'fakegames:search',
  refresh: 'fakegames:refresh',
  launch: 'fakegames:launch',
  stop: 'fakegames:stop',
  stopAll: 'fakegames:stopAll',
  toggleFav: 'fakegames:toggleFav',
  startQuest: 'fakegames:startQuest',
  changed: 'fakegames:changed'
} as const

export interface FakeGamesApi {
  getState(): Promise<FakeGamesState>
  search(query: string): Promise<GameEntry[]>
  refresh(): Promise<FakeGamesState>
  launch(id: string): Promise<FakeGamesState>
  stop(exePath: string): Promise<FakeGamesState>
  stopAll(): Promise<FakeGamesState>
  toggleFav(id: string): Promise<FakeGamesState>
  startQuest(id: string, minutes: number): Promise<FakeGamesState>
  onChanged(cb: (state: FakeGamesState) => void): () => void
}
