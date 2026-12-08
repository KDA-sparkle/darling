import type { QuestFarmApi } from '@shared/questfarm'
import type { AutoBumpApi } from '@shared/autobump'
import type { BadgesApi } from '@shared/badges'
import type { TwApi } from '@shared/twitch'
import type { DsApi } from '@shared/dbsearch'
import type { GrApi } from '@shared/greeter'
import type { CkApi } from '@shared/checker'

declare global {
  interface Window {
    questfarm: QuestFarmApi
    autobump: AutoBumpApi
    badges: BadgesApi
    twitch: TwApi
    dbsearch: DsApi
    greeter: GrApi
    checker: CkApi
  }
}

export {}
