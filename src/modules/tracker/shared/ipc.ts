import { z } from 'zod'
import {
  LabQuestSchema,
  QuestSchema,
  QuestTemplateSchema,
  SessionSchema,
  SettingsSchema,
  type AppState,
  type LabState
} from './schemas'

/**
 * The complete IPC surface. The preload exposes exactly these channels, and the
 * main process validates every payload against the schema listed here.
 */

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)
const none = z.undefined()

export const SettingsPatchSchema = SettingsSchema.partial().extend({
  notifications: SettingsSchema.shape.notifications.partial().optional()
})
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

export const INVOKE = {
  'state:get': none,
  'quest:save': QuestSchema,
  'quest:delete': id,
  'quests:clear': none,
  'session:save': SessionSchema,
  'session:delete': id,
  'template:save': QuestTemplateSchema,
  'template:delete': id,
  'settings:update': SettingsPatchSchema,
  'settings:reset': none,
  'reminder:snooze': z.object({ key: z.string().min(1).max(200), minutes: z.number().int().min(1).max(24 * 60) }),
  'reminder:handle': z.object({ key: z.string().min(1).max(200) }),
  'reminder:preview': none,
  'data:export': none,
  'data:import': z.object({ mode: z.enum(['merge', 'replace']) }),
  'import:ocr': z.object({ dataUrl: z.string().min(32).max(16_000_000) }),
  'external:open': z.string().max(2048),
  'clipboard:write': z.string().max(20_000),
  'shortcut:pick': none,
  'shortcut:launch': id,
  'image:pick': none,
  'diagnostics:run': none,
  'diagnostics:export': none,
  'lab:get': none,
  'lab:save-quest': LabQuestSchema,
  'lab:delete-quest': id,
  'lab:set-clock': z.object({ simNow: z.iso.datetime({ offset: true }) }),
  'lab:advance': z.object({ minutes: z.number().int().min(-60 * 24 * 30).max(60 * 24 * 30) }),
  'lab:progress-tick': none,
  'lab:reset': none,
  'lab:load-scenario': z.string().min(1).max(64),
  'lab:test-notification': id,
  'lab:export': none,
  'lab:import': none
} as const

export type InvokeChannel = keyof typeof INVOKE
export type InvokePayload<C extends InvokeChannel> = z.infer<(typeof INVOKE)[C]>

export type DiagnosticStatus = 'passed' | 'warning' | 'failed' | 'unsupported' | 'unknown' | 'not-tested'

export interface DiagnosticCheck {
  id: string
  status: DiagnosticStatus
  /** i18n key for the check's label. */
  label: string
  detail: string
}

export interface DiagnosticsReport {
  generatedAt: string
  checks: DiagnosticCheck[]
}

export interface AppMeta {
  version: string
  platform: string
  timeZone: string
  storageWarning: string | null
}

export type FileResult = { ok: true; path: string; summary?: string } | { ok: false; reason: 'cancelled' | 'invalid' | 'error'; message?: string }

export interface InvokeResult {
  'state:get': { state: AppState; meta: AppMeta }
  'quest:save': AppState
  'quest:delete': AppState
  'quests:clear': AppState
  'session:save': AppState
  'session:delete': AppState
  'template:save': AppState
  'template:delete': AppState
  'settings:update': AppState
  'settings:reset': AppState
  'reminder:snooze': AppState
  'reminder:handle': AppState
  'reminder:preview': { shown: boolean; muted?: boolean }
  'data:export': FileResult
  'data:import': FileResult
  'import:ocr': { text: string }
  'external:open': { opened: boolean }
  'clipboard:write': { ok: true }
  'shortcut:pick': { path: string | null; error?: string }
  'shortcut:launch': { ok: boolean; error?: string }
  'image:pick': { dataUrl: string | null; error?: string }
  'diagnostics:run': DiagnosticsReport
  'diagnostics:export': FileResult
  'lab:get': LabState
  'lab:save-quest': LabState
  'lab:delete-quest': LabState
  'lab:set-clock': LabState
  'lab:advance': LabState
  'lab:progress-tick': LabState
  'lab:reset': LabState
  'lab:load-scenario': LabState
  'lab:test-notification': { shown: boolean; muted?: boolean; deferredByQuietHours: boolean }
  'lab:export': FileResult
  'lab:import': FileResult
}

/** Main → renderer push events. */
export interface PushEvents {
  'state:changed': AppState
  'lab:changed': LabState
  'nav:goto': string
}
export type PushChannel = keyof PushEvents
export const PUSH_CHANNELS: PushChannel[] = ['state:changed', 'lab:changed', 'nav:goto']

export type IpcError = { __ipcError: true; message: string }

export function isIpcError(v: unknown): v is IpcError {
  return typeof v === 'object' && v !== null && (v as IpcError).__ipcError === true
}

export interface Api {
  invoke<C extends InvokeChannel>(
    channel: C,
    ...payload: InvokePayload<C> extends undefined ? [] : [InvokePayload<C>]
  ): Promise<InvokeResult[C]>
  on<C extends PushChannel>(channel: C, listener: (payload: PushEvents[C]) => void): () => void
}
