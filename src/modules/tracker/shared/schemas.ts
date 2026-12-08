import { z } from 'zod'

/**
 * Data models. Every persisted or IPC-transferred object is defined here as a
 * zod schema so the same validation runs on load, on import and on every IPC call.
 */

export const SCHEMA_VERSION = 1

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)
const isoDate = z.iso.datetime({ offset: true })
const shortText = (max: number) => z.string().max(max)

/** https-only URL, used for every link the app may open externally. */
export const HttpsUrlSchema = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v)
      return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.')
    } catch {
      return false
    }
  }, 'Must be a valid https:// URL')

/** Embedded reward image chosen by the user from disk. No remote images are ever loaded. */
export const ImageDataUrlSchema = z
  .string()
  .max(720_000)
  .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/)

/**
 * Where a value came from.
 * - verified: obtained from a supported, authorized source (no such source exists today, see docs/CAPABILITY_MATRIX.md)
 * - manual: entered or maintained by the user
 * - unavailable: not accessible through the implemented integration
 */
export const ProvenanceSchema = z.enum(['verified', 'manual', 'unavailable'])
export type Provenance = z.infer<typeof ProvenanceSchema>

export const QuestCategorySchema = z.enum(['play', 'stream', 'watch', 'in-game', 'other'])
export type QuestCategory = z.infer<typeof QuestCategorySchema>

export const RewardTypeSchema = z.enum([
  'decoration',
  'avatar-effect',
  'orbs',
  'game-item',
  'game-code',
  'other'
])
export type RewardType = z.infer<typeof RewardTypeSchema>

export const PrioritySchema = z.enum(['low', 'normal', 'high', 'critical'])
export type Priority = z.infer<typeof PrioritySchema>

/** The user's own organizational status. Never derived from Discord. */
export const QuestStatusSchema = z.enum(['not-started', 'in-progress', 'awaiting-claim', 'claimed'])
export type QuestStatus = z.infer<typeof QuestStatusSchema>

export const ObjectiveSchema = z.object({
  id,
  text: z.string().min(1).max(300),
  done: z.boolean(),
  estimateMinutes: z.number().int().min(0).max(10_000).nullable()
})
export type Objective = z.infer<typeof ObjectiveSchema>

export const DeadlineSchema = z
  .object({
    expiresAt: isoDate.nullable(),
    source: ProvenanceSchema
  })
  .refine((d) => (d.expiresAt === null) === (d.source === 'unavailable'), {
    message: 'A deadline is either known (verified/manual) or unavailable'
  })
export type Deadline = z.infer<typeof DeadlineSchema>

/** Actual quest progress as shown by Discord — kept separate from the personal checklist. */
export const ActualProgressSchema = z
  .object({
    source: ProvenanceSchema,
    percent: z.number().min(0).max(100).nullable(),
    note: shortText(300),
    recordedAt: isoDate.nullable()
  })
  .refine((p) => (p.percent === null) === (p.source === 'unavailable'), {
    message: 'Progress is either recorded (verified/manual) or unavailable'
  })
export type ActualProgress = z.infer<typeof ActualProgressSchema>

export const RewardSchema = z.object({
  name: shortText(120),
  type: RewardTypeSchema,
  description: shortText(1000),
  imageDataUrl: ImageDataUrlSchema.nullable(),
  claimInstructions: shortText(2000),
  officialUrl: HttpsUrlSchema.nullable(),
  /** Availability to this user. Only "confirmed-by-user" or "unconfirmed" are possible without an integration. */
  availability: z.enum(['unconfirmed', 'confirmed-by-user']),
  availabilityConditions: shortText(1000),
  claim: z.object({
    value: z.enum(['unknown', 'not-claimed', 'claimed']),
    source: ProvenanceSchema
  })
})
export type Reward = z.infer<typeof RewardSchema>

export const QuestSchema = z.object({
  id,
  title: z.string().min(1).max(160),
  game: shortText(120),
  partner: shortText(120),
  category: QuestCategorySchema,
  requirements: shortText(4000),
  officialUrl: HttpsUrlSchema.nullable(),
  reward: RewardSchema,
  deadline: DeadlineSchema,
  actualProgress: ActualProgressSchema,
  objectives: z.array(ObjectiveSchema).max(50),
  notes: shortText(10_000),
  /** User estimate of total effort in minutes. Always presented as an estimate. */
  estimatedMinutes: z.number().int().min(0).max(10_000).nullable(),
  priority: PrioritySchema,
  tags: z.array(z.string().min(1).max(32)).max(20),
  favorite: z.boolean(),
  planningPaused: z.boolean(),
  notificationsEnabled: z.boolean(),
  /** Extra reminder offsets (minutes before expiry) for this quest. */
  customReminderMinutes: z.array(z.number().int().min(1).max(60 * 24 * 30)).max(5),
  launchShortcutId: id.nullable(),
  status: QuestStatusSchema,
  createdAt: isoDate,
  updatedAt: isoDate
})
export type Quest = z.infer<typeof QuestSchema>

export const QuestTemplateSchema = z.object({
  id,
  name: z.string().min(1).max(80),
  category: QuestCategorySchema,
  requirements: shortText(4000),
  rewardType: RewardTypeSchema,
  estimatedMinutes: z.number().int().min(0).max(10_000).nullable(),
  objectives: z.array(z.string().min(1).max(300)).max(50),
  builtIn: z.boolean()
})
export type QuestTemplate = z.infer<typeof QuestTemplateSchema>

export const SessionSchema = z.object({
  id,
  title: z.string().min(1).max(120),
  startAt: isoDate,
  durationMinutes: z.number().int().min(5).max(24 * 60),
  /** Ordered: the user's manual plan order. */
  questIds: z.array(id).max(50),
  checklist: z
    .array(z.object({ id, text: z.string().min(1).max(300), done: z.boolean() }))
    .max(50),
  notify: z.boolean(),
  completed: z.boolean()
})
export type Session = z.infer<typeof SessionSchema>

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const LaunchShortcutSchema = z.object({
  id,
  name: z.string().min(1).max(80),
  /** Absolute local path to an .exe or .lnk, re-validated in the main process before every launch. */
  path: z.string().min(3).max(1024)
})
export type LaunchShortcut = z.infer<typeof LaunchShortcutSchema>

export const ReminderOffsets = [1440, 360, 60] as const

export const SettingsSchema = z.object({
  language: z.enum(['en', 'fr']),
  theme: z.enum(['dark', 'midnight', 'yandere']),
  accent: z.enum(['violet', 'magenta', 'cyan', 'emerald', 'yandere']),
  compact: z.boolean(),
  notifications: z.object({
    enabled: z.boolean(),
    quietHours: z.object({ enabled: z.boolean(), start: hhmm, end: hhmm }),
    defaultReminderMinutes: z.array(z.number().int().min(1).max(60 * 24 * 30)).max(8),
    sessionStartReminder: z.boolean()
  }),
  defaultEstimateMinutes: z.number().int().min(0).max(10_000),
  soonThresholdHours: z.number().int().min(1).max(72),
  launchAtStartup: z.boolean(),
  minimizeToTray: z.boolean(),
  launchShortcuts: z.array(LaunchShortcutSchema).max(50)
})
export type Settings = z.infer<typeof SettingsSchema>

export const ReminderRecordSchema = z.object({
  status: z.enum(['fired', 'handled', 'snoozed', 'missed']),
  at: isoDate,
  snoozeUntil: isoDate.nullable()
})
export type ReminderRecord = z.infer<typeof ReminderRecordSchema>

export const RecentReminderSchema = z.object({
  key: z.string().max(200),
  title: z.string().max(200),
  body: z.string().max(500),
  firedAt: isoDate
})
export type RecentReminder = z.infer<typeof RecentReminderSchema>

export const AppStateSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  quests: z.array(QuestSchema).max(1000),
  sessions: z.array(SessionSchema).max(500),
  templates: z.array(QuestTemplateSchema).max(200),
  settings: SettingsSchema,
  reminders: z.record(z.string().max(200), ReminderRecordSchema),
  /** Rolling list of the last few reminders shown — not a history or analytics log. */
  recentReminders: z.array(RecentReminderSchema).max(20)
})
export type AppState = z.infer<typeof AppStateSchema>

/** User data export: shortcuts (local executable paths) are deliberately excluded. */
export const ExportFileSchema = z.object({
  format: z.literal('dqm-export'),
  version: z.literal(1),
  exportedAt: isoDate,
  quests: z.array(QuestSchema).max(1000),
  sessions: z.array(SessionSchema).max(500),
  templates: z.array(QuestTemplateSchema).max(200),
  settings: SettingsSchema.omit({ launchShortcuts: true }).optional()
})
export type ExportFile = z.infer<typeof ExportFileSchema>

// ---------------------------------------------------------------- Lab Mode

export const LabQuestSchema = QuestSchema.extend({
  /** Marks every Lab entity. Lab data lives in a separate file and is never merged into real data. */
  simulation: z.literal(true),
  simProgress: z.number().min(0).max(100).nullable(),
  rewardConfirmation: z.enum(['none', 'pending', 'delayed', 'confirmed']),
  integrationAvailable: z.boolean()
})
export type LabQuest = z.infer<typeof LabQuestSchema>

export const LabLogEntrySchema = z.object({ at: isoDate, simAt: isoDate, message: z.string().max(500) })
export type LabLogEntry = z.infer<typeof LabLogEntrySchema>

export const LabStateSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  simulation: z.literal(true),
  simNow: isoDate,
  scenarioId: z.string().max(64).nullable(),
  quests: z.array(LabQuestSchema).max(200),
  reminders: z.record(z.string().max(200), ReminderRecordSchema),
  log: z.array(LabLogEntrySchema).max(200)
})
export type LabState = z.infer<typeof LabStateSchema>

export const LabFixtureSchema = z.object({
  format: z.literal('dqm-lab-fixture'),
  version: z.literal(1),
  simulation: z.literal(true),
  name: z.string().min(1).max(120),
  description: z.string().max(1000),
  simNow: isoDate,
  quests: z.array(LabQuestSchema).max(200)
})
export type LabFixture = z.infer<typeof LabFixtureSchema>
