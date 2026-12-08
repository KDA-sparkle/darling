import type { QuestFarmApi } from '@shared/questfarm'
import type { AutoBumpApi } from '@shared/autobump'
import type { BadgesApi } from '@shared/badges'

declare global {
  interface Window {
    questfarm: QuestFarmApi
    autobump: AutoBumpApi
    badges: BadgesApi
  }
}

export {}
