import { defaultSettings } from './defaults'
import {
  LabFixtureSchema,
  LabStateSchema,
  SCHEMA_VERSION,
  type LabFixture,
  type LabQuest,
  type LabState,
  type Objective
} from './schemas'
import { MINUTE } from './time'

/**
 * Lab Mode: an offline simulator over synthetic data. Nothing here talks to
 * Discord, and Lab state is persisted in its own file, separate from real quests.
 */

export const SIM_LABEL = 'SIMULATION'
/** Fixed base so scenarios and fixtures are deterministic. */
export const SIM_BASE = '2026-11-02T18:00:00.000Z'

export function emptyLabState(simNow = SIM_BASE): LabState {
  return { schemaVersion: SCHEMA_VERSION, simulation: true, simNow, scenarioId: null, quests: [], reminders: {}, log: [] }
}

interface LabQuestSpec {
  id: string
  title: string
  game: string
  category: LabQuest['category']
  expiresInMinutes: number | null
  objectives?: [string, boolean, number | null][]
  estimatedMinutes?: number | null
  simProgress?: number | null
  status?: LabQuest['status']
  rewardName: string
  rewardType: LabQuest['reward']['type']
  rewardConfirmation?: LabQuest['rewardConfirmation']
  integrationAvailable?: boolean
  priority?: LabQuest['priority']
}

export function makeLabQuest(spec: LabQuestSpec, simNow: string): LabQuest {
  const base = Date.parse(simNow)
  const expiresAt = spec.expiresInMinutes === null ? null : new Date(base + spec.expiresInMinutes * MINUTE).toISOString()
  const objectives: Objective[] = (spec.objectives ?? []).map(([text, done, est], i) => ({
    id: `${spec.id}-o${i + 1}`,
    text,
    done,
    estimateMinutes: est
  }))
  return {
    id: spec.id,
    title: spec.title,
    game: spec.game,
    partner: '',
    category: spec.category,
    requirements: `${SIM_LABEL}: synthetic requirement for testing.`,
    officialUrl: null,
    reward: {
      name: spec.rewardName,
      type: spec.rewardType,
      description: `${SIM_LABEL} reward — not a real Discord reward.`,
      imageDataUrl: null,
      claimInstructions: '',
      officialUrl: null,
      availability: 'unconfirmed',
      availabilityConditions: '',
      claim: { value: 'unknown', source: 'unavailable' }
    },
    // Lab deadlines are typed as "manual" because they are user-defined synthetic values;
    // the UI labels every Lab value as SIMULATION regardless.
    deadline: expiresAt ? { expiresAt, source: 'manual' } : { expiresAt: null, source: 'unavailable' },
    actualProgress: { source: 'unavailable', percent: null, note: '', recordedAt: null },
    objectives,
    notes: '',
    estimatedMinutes: spec.estimatedMinutes ?? null,
    priority: spec.priority ?? 'normal',
    tags: ['lab'],
    favorite: false,
    planningPaused: false,
    notificationsEnabled: true,
    customReminderMinutes: [],
    launchShortcutId: null,
    status: spec.status ?? 'in-progress',
    createdAt: simNow,
    updatedAt: simNow,
    simulation: true,
    simProgress: spec.simProgress === undefined ? 0 : spec.simProgress,
    rewardConfirmation: spec.rewardConfirmation ?? 'none',
    integrationAvailable: spec.integrationAvailable ?? false
  }
}

export type ScenarioId =
  | 'expiring-soon'
  | 'multi-objective'
  | 'completed-local'
  | 'expired'
  | 'missing-progress'
  | 'delayed-reward'
  | 'integration-unavailable'

export interface LabScenario {
  id: ScenarioId
  name: string
  description: string
  specs: LabQuestSpec[]
}

export const LAB_SCENARIOS: LabScenario[] = [
  {
    id: 'expiring-soon',
    name: 'Quest expiring soon',
    description: 'One quest expires in 90 minutes with 15 minutes of estimated effort; others are later.',
    specs: [
      { id: 'sim-a', title: 'Neon Rally — play 15 min', game: 'Neon Rally', category: 'play', expiresInMinutes: 90, estimatedMinutes: 15, simProgress: 20, rewardName: 'Chrome Trail decoration', rewardType: 'decoration' },
      { id: 'sim-b', title: 'Orbit Tactics — stream 30 min', game: 'Orbit Tactics', category: 'stream', expiresInMinutes: 60 * 26, estimatedMinutes: 30, simProgress: 0, rewardName: 'Starlight effect', rewardType: 'avatar-effect' },
      { id: 'sim-c', title: 'Trailer watch', game: 'Hollow Peak', category: 'watch', expiresInMinutes: null, estimatedMinutes: 5, simProgress: 0, rewardName: '700 Orbs', rewardType: 'orbs' }
    ]
  },
  {
    id: 'multi-objective',
    name: 'Multiple objectives',
    description: 'A quest with four objectives, some with per-objective estimates.',
    specs: [
      {
        id: 'sim-multi', title: 'Siege Protocol — season opener', game: 'Siege Protocol', category: 'in-game', expiresInMinutes: 60 * 72, estimatedMinutes: 60, simProgress: 35,
        objectives: [['Launch the game', true, 2], ['Play 3 matches', false, 30], ['Win one round as defender', false, 15], ['Redeem the code', false, 5]],
        rewardName: 'Operator skin', rewardType: 'game-item', priority: 'high'
      }
    ]
  },
  {
    id: 'completed-local',
    name: 'Completed local simulation',
    description: 'Simulated progress reached 100% and the reward is confirmed inside the simulation.',
    specs: [
      { id: 'sim-done', title: 'Pixel Forge — play 15 min', game: 'Pixel Forge', category: 'play', expiresInMinutes: 60 * 20, estimatedMinutes: 15, simProgress: 100, status: 'awaiting-claim', rewardConfirmation: 'confirmed', rewardName: 'Anvil decoration', rewardType: 'decoration', objectives: [['Launch', true, null], ['Play 15 minutes', true, null]] }
    ]
  },
  {
    id: 'expired',
    name: 'Expired quest',
    description: 'A quest whose deadline passed two hours ago at 60% progress.',
    specs: [
      { id: 'sim-expired', title: 'Drift Kings — stream 15 min', game: 'Drift Kings', category: 'stream', expiresInMinutes: -120, estimatedMinutes: 15, simProgress: 60, rewardName: 'Tire smoke effect', rewardType: 'avatar-effect' }
    ]
  },
  {
    id: 'missing-progress',
    name: 'Missing progress data',
    description: 'Progress is unknown (null); the UI must show "unavailable", never 0%.',
    specs: [
      { id: 'sim-noprog', title: 'Mythic Isles — in-game event', game: 'Mythic Isles', category: 'in-game', expiresInMinutes: 60 * 8, estimatedMinutes: null, simProgress: null, rewardName: 'Event code', rewardType: 'game-code' }
    ]
  },
  {
    id: 'delayed-reward',
    name: 'Delayed reward confirmation',
    description: 'Progress is complete but reward confirmation is delayed.',
    specs: [
      { id: 'sim-delay', title: 'Starfall — watch trailer', game: 'Starfall', category: 'watch', expiresInMinutes: 60 * 5, estimatedMinutes: 5, simProgress: 100, status: 'awaiting-claim', rewardConfirmation: 'delayed', rewardName: '500 Orbs', rewardType: 'orbs' }
    ]
  },
  {
    id: 'integration-unavailable',
    name: 'Unavailable integration',
    description: 'The data source is unavailable: progress and deadline are unknown.',
    specs: [
      { id: 'sim-offline', title: 'Unknown partner quest', game: 'Unknown', category: 'other', expiresInMinutes: null, estimatedMinutes: null, simProgress: null, integrationAvailable: false, rewardName: 'Unknown reward', rewardType: 'other' }
    ]
  }
]

export function scenarioFixture(sc: LabScenario, simNow = SIM_BASE): LabFixture {
  return LabFixtureSchema.parse({
    format: 'dqm-lab-fixture',
    version: 1,
    simulation: true,
    name: sc.name,
    description: sc.description,
    simNow,
    quests: sc.specs.map((s) => makeLabQuest(s, simNow))
  })
}

export function loadScenario(id: string, now = new Date()): LabState {
  const sc = LAB_SCENARIOS.find((s) => s.id === id)
  if (!sc) throw new Error(`Unknown scenario: ${id}`)
  const fx = scenarioFixture(sc)
  return withLog({ ...emptyLabState(fx.simNow), scenarioId: sc.id, quests: fx.quests }, `Loaded scenario "${sc.name}"`, now)
}

export function stateFromFixture(fx: LabFixture, now = new Date()): LabState {
  return withLog({ ...emptyLabState(fx.simNow), quests: fx.quests }, `Imported fixture "${fx.name}"`, now)
}

export function fixtureFromState(state: LabState, name: string): LabFixture {
  return LabFixtureSchema.parse({
    format: 'dqm-lab-fixture',
    version: 1,
    simulation: true,
    name,
    description: `Exported Lab simulation (${state.quests.length} quests)`,
    simNow: state.simNow,
    quests: state.quests
  })
}

export function withLog(state: LabState, message: string, now = new Date()): LabState {
  const entry = { at: now.toISOString(), simAt: state.simNow, message: message.slice(0, 500) }
  return LabStateSchema.parse({ ...state, log: [entry, ...state.log].slice(0, 200) })
}

export function advanceClock(state: LabState, minutes: number, now = new Date()): LabState {
  const simNow = new Date(Date.parse(state.simNow) + minutes * MINUTE).toISOString()
  const sign = minutes >= 0 ? '+' : '−'
  return withLog({ ...state, simNow }, `Clock ${sign}${Math.abs(minutes)} min`, now)
}

export function setClock(state: LabState, simNow: string, now = new Date()): LabState {
  return withLog({ ...state, simNow: new Date(simNow).toISOString() }, 'Clock set', now)
}

/**
 * Deterministic synthetic progress update: every in-progress, unexpired quest with
 * known simulated progress advances 25 points. Reaching 100 moves it to "awaiting-claim".
 */
export function progressTick(state: LabState, now = new Date()): LabState {
  const t = Date.parse(state.simNow)
  let changed = 0
  const quests = state.quests.map((q): LabQuest => {
    const expired = q.deadline.expiresAt !== null && Date.parse(q.deadline.expiresAt) <= t
    if (expired || q.simProgress === null || q.simProgress >= 100 || !(q.status === 'in-progress' || q.status === 'not-started')) return q
    changed++
    const simProgress = Math.min(100, q.simProgress + 25)
    return {
      ...q,
      simProgress,
      status: simProgress >= 100 ? 'awaiting-claim' : 'in-progress',
      rewardConfirmation: simProgress >= 100 ? 'pending' : q.rewardConfirmation,
      updatedAt: state.simNow
    }
  })
  return withLog({ ...state, quests }, `Progress tick: ${changed} quest(s) advanced`, now)
}

/** Settings used to evaluate reminders inside the simulation (quiet hours ignored). */
export function labReminderSettings() {
  const s = defaultSettings()
  return { ...s, notifications: { ...s.notifications, quietHours: { ...s.notifications.quietHours, enabled: false } } }
}
