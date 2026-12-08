import {
  SCHEMA_VERSION,
  type AppState,
  type Quest,
  type QuestTemplate,
  type Session,
  type Settings
} from './schemas'

export function newId(): string {
  return globalThis.crypto.randomUUID()
}

export function defaultSettings(language: Settings['language'] = 'en'): Settings {
  return {
    language,
    theme: 'yandere',
    accent: 'yandere',
    compact: false,
    notifications: {
      enabled: true,
      quietHours: { enabled: false, start: '23:00', end: '08:00' },
      defaultReminderMinutes: [1440, 360, 60],
      sessionStartReminder: true
    },
    defaultEstimateMinutes: 30,
    soonThresholdHours: 6,
    launchAtStartup: false,
    minimizeToTray: false,
    launchShortcuts: []
  }
}

export const BUILT_IN_TEMPLATES: QuestTemplate[] = [
  {
    id: 'tpl-play',
    name: 'Play a game',
    category: 'play',
    requirements: 'Play the game for the required duration with the Discord desktop app open.',
    rewardType: 'decoration',
    estimatedMinutes: 15,
    objectives: ['Accept the quest in Discord', 'Launch the required game', 'Play for the required duration', 'Claim the reward in Discord'],
    builtIn: true
  },
  {
    id: 'tpl-stream',
    name: 'Stream a game',
    category: 'stream',
    requirements: 'Stream the game to a friend in a voice channel for the required duration.',
    rewardType: 'avatar-effect',
    estimatedMinutes: 15,
    objectives: ['Accept the quest in Discord', 'Join a voice channel with a friend', 'Stream the required game', 'Claim the reward in Discord'],
    builtIn: true
  },
  {
    id: 'tpl-watch',
    name: 'Watch a video',
    category: 'watch',
    requirements: 'Watch the quest video in Discord.',
    rewardType: 'orbs',
    estimatedMinutes: 5,
    objectives: ['Accept the quest in Discord', 'Watch the specified video', 'Claim the reward in Discord'],
    builtIn: true
  },
  {
    id: 'tpl-ingame',
    name: 'In-game action',
    category: 'in-game',
    requirements: 'Complete the required in-game objective.',
    rewardType: 'game-item',
    estimatedMinutes: 30,
    objectives: ['Accept the quest in Discord', 'Launch the required game', 'Complete the required match objective', 'Redeem the code on the partner site'],
    builtIn: true
  }
]

export function defaultState(language: Settings['language'] = 'en'): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    quests: [],
    sessions: [],
    templates: [...BUILT_IN_TEMPLATES],
    settings: defaultSettings(language),
    reminders: {},
    recentReminders: []
  }
}

export function blankQuest(now: Date, settings: Settings): Quest {
  const iso = now.toISOString()
  return {
    id: newId(),
    title: '',
    game: '',
    partner: '',
    category: 'play',
    requirements: '',
    officialUrl: null,
    reward: {
      name: '',
      type: 'decoration',
      description: '',
      imageDataUrl: null,
      claimInstructions: '',
      officialUrl: null,
      availability: 'unconfirmed',
      availabilityConditions: '',
      claim: { value: 'unknown', source: 'unavailable' }
    },
    deadline: { expiresAt: null, source: 'unavailable' },
    actualProgress: { source: 'unavailable', percent: null, note: '', recordedAt: null },
    objectives: [],
    notes: '',
    estimatedMinutes: settings.defaultEstimateMinutes || null,
    priority: 'normal',
    tags: [],
    favorite: false,
    planningPaused: false,
    notificationsEnabled: true,
    customReminderMinutes: [],
    launchShortcutId: null,
    status: 'not-started',
    createdAt: iso,
    updatedAt: iso
  }
}

export function questFromTemplate(tpl: QuestTemplate, now: Date, settings: Settings): Quest {
  const q = blankQuest(now, settings)
  return {
    ...q,
    title: tpl.builtIn ? '' : tpl.name,
    category: tpl.category,
    requirements: tpl.requirements,
    estimatedMinutes: tpl.estimatedMinutes,
    reward: { ...q.reward, type: tpl.rewardType },
    objectives: tpl.objectives.map((text) => ({ id: newId(), text, done: false, estimateMinutes: null }))
  }
}

export function blankSession(start: Date): Session {
  return {
    id: newId(),
    title: '',
    startAt: start.toISOString(),
    durationMinutes: 60,
    questIds: [],
    checklist: [],
    notify: true,
    completed: false
  }
}
