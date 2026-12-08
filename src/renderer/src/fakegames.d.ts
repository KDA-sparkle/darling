import type { FakeGamesApi } from '@shared/fakegames'

declare global {
  interface Window {
    fakegames: FakeGamesApi
  }
}

export {}
