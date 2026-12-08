import type { QuestFarmApi } from '@shared/questfarm'
import type { AutoBumpApi } from '@shared/autobump'
import type { BadgesApi } from '@shared/badges'
import type { TwApi } from '@shared/twitch'
import type { DsApi } from '@shared/dbsearch'
import type { ApApi } from '@shared/apollo'

declare global {
  interface Window {
    questfarm: QuestFarmApi
    autobump: AutoBumpApi
    badges: BadgesApi
    twitch: TwApi
    dbsearch: DsApi
    apollo: ApApi
  }
}

export {}
