import { BUILT_IN_TEMPLATES, defaultSettings, defaultState } from '@tracker-shared/defaults'
import type { SettingsPatch } from '@tracker-shared/ipc'
import { pruneRecords } from '@tracker-shared/reminders'
import {
  AppStateSchema,
  ExportFileSchema,
  SettingsSchema,
  type AppState,
  type ExportFile,
  type Quest,
  type QuestTemplate,
  type RecentReminder,
  type ReminderRecord,
  type Session,
  type Settings
} from '@tracker-shared/schemas'
import { JsonStore } from './store'

export type ShortcutValidator = (path: string) => string | null

/**
 * Owner of the real (non-Lab) application state. All mutations go through here
 * and are validated before they are written.
 */
export class AppStateService {
  readonly store: JsonStore<typeof AppStateSchema>
  private listeners = new Set<(s: AppState) => void>()

  constructor(
    filePath: string,
    private readonly validateShortcut: ShortcutValidator,
    language: Settings['language'] = 'en'
  ) {
    this.store = new JsonStore(filePath, AppStateSchema, () => defaultState(language), migrateState)
  }

  get(): AppState {
    return this.store.get()
  }

  onChange(fn: (s: AppState) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(fn: (s: AppState) => AppState): AppState {
    const next = this.store.update(fn)
    for (const l of this.listeners) l(next)
    return next
  }

  saveQuest(q: Quest, now = new Date()): AppState {
    return this.commit((s) => {
      const exists = s.quests.some((x) => x.id === q.id)
      const quest = { ...q, updatedAt: now.toISOString() }
      if (quest.launchShortcutId && !s.settings.launchShortcuts.some((x) => x.id === quest.launchShortcutId)) {
        quest.launchShortcutId = null
      }
      return withPrunedReminders({
        ...s,
        quests: exists ? s.quests.map((x) => (x.id === q.id ? quest : x)) : [...s.quests, quest]
      })
    })
  }

  deleteQuest(id: string): AppState {
    return this.commit((s) =>
      withPrunedReminders({
        ...s,
        quests: s.quests.filter((q) => q.id !== id),
        sessions: s.sessions.map((x) => ({ ...x, questIds: x.questIds.filter((qid) => qid !== id) }))
      })
    )
  }

  clearQuests(): AppState {
    return this.commit((s) =>
      withPrunedReminders({
        ...s,
        quests: [],
        sessions: [],
        templates: s.templates.filter((t) => t.builtIn),
        recentReminders: []
      })
    )
  }

  saveSession(session: Session): AppState {
    return this.commit((s) => {
      const known = new Set(s.quests.map((q) => q.id))
      const clean = { ...session, questIds: [...new Set(session.questIds)].filter((id) => known.has(id)) }
      const exists = s.sessions.some((x) => x.id === session.id)
      return withPrunedReminders({
        ...s,
        sessions: exists ? s.sessions.map((x) => (x.id === session.id ? clean : x)) : [...s.sessions, clean]
      })
    })
  }

  deleteSession(id: string): AppState {
    return this.commit((s) => withPrunedReminders({ ...s, sessions: s.sessions.filter((x) => x.id !== id) }))
  }

  saveTemplate(t: QuestTemplate): AppState {
    if (BUILT_IN_TEMPLATES.some((b) => b.id === t.id)) throw new Error('Built-in templates cannot be modified')
    const tpl = { ...t, builtIn: false }
    return this.commit((s) => ({
      ...s,
      templates: s.templates.some((x) => x.id === t.id)
        ? s.templates.map((x) => (x.id === t.id ? tpl : x))
        : [...s.templates, tpl]
    }))
  }

  deleteTemplate(id: string): AppState {
    return this.commit((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== id || t.builtIn) }))
  }

  updateSettings(patch: SettingsPatch): AppState {
    const current = this.get().settings
    const merged = SettingsSchema.parse({
      ...current,
      ...patch,
      notifications: { ...current.notifications, ...(patch.notifications ?? {}) }
    })
    for (const sc of merged.launchShortcuts) {
      const err = this.validateShortcut(sc.path)
      if (err) throw new Error(`Shortcut "${sc.name}": ${err}`)
    }
    merged.notifications.defaultReminderMinutes = [...new Set(merged.notifications.defaultReminderMinutes)].sort((a, b) => b - a)
    return this.commit((s) => {
      const ids = new Set(merged.launchShortcuts.map((x) => x.id))
      return withPrunedReminders({
        ...s,
        settings: merged,
        quests: s.quests.map((q) => (q.launchShortcutId && !ids.has(q.launchShortcutId) ? { ...q, launchShortcutId: null } : q))
      })
    })
  }

  resetSettings(): AppState {
    const keepShortcuts = this.get().settings.launchShortcuts
    return this.commit((s) =>
      withPrunedReminders({ ...s, settings: { ...defaultSettings(s.settings.language), launchShortcuts: keepShortcuts } })
    )
  }

  setReminderRecords(records: Record<string, ReminderRecord>, recent: RecentReminder[] = []): AppState {
    return this.commit((s) => ({
      ...s,
      reminders: { ...s.reminders, ...records },
      recentReminders: [...recent, ...s.recentReminders].slice(0, 20)
    }))
  }

  snoozeReminder(key: string, minutes: number, now = new Date()): AppState {
    const until = new Date(now.getTime() + minutes * 60_000).toISOString()
    return this.setReminderRecords({ [key]: { status: 'snoozed', at: now.toISOString(), snoozeUntil: until } })
  }

  handleReminder(key: string, now = new Date()): AppState {
    return this.setReminderRecords({ [key]: { status: 'handled', at: now.toISOString(), snoozeUntil: null } })
  }

  // ------------------------------------------------------------ import/export

  exportData(now = new Date()): ExportFile {
    const s = this.get()
    const { launchShortcuts: _omit, ...settings } = s.settings
    return {
      format: 'dqm-export',
      version: 1,
      exportedAt: now.toISOString(),
      quests: s.quests,
      sessions: s.sessions,
      templates: s.templates.filter((t) => !t.builtIn),
      settings
    }
  }

  /**
   * Import a previously exported file. Launch shortcuts are never imported, and
   * imported quests lose any shortcut reference, so imported data can't cause
   * anything to execute.
   */
  importData(raw: unknown, mode: 'merge' | 'replace'): { state: AppState; summary: string } {
    const file = ExportFileSchema.parse(raw)
    const quests = file.quests.map((q) => ({ ...q, launchShortcutId: null }))
    const templates = file.templates
      .filter((t) => !BUILT_IN_TEMPLATES.some((b) => b.id === t.id))
      .map((t) => ({ ...t, builtIn: false }))
    const state = this.commit((s) => {
      const settings = file.settings ? { ...file.settings, launchShortcuts: s.settings.launchShortcuts } : s.settings
      if (mode === 'replace') {
        return withPrunedReminders({
          ...s,
          quests,
          sessions: file.sessions,
          templates: [...BUILT_IN_TEMPLATES, ...templates],
          settings,
          recentReminders: []
        })
      }
      return withPrunedReminders({
        ...s,
        quests: mergeById(s.quests, quests, (a, b) => b.updatedAt >= a.updatedAt),
        sessions: mergeById(s.sessions, file.sessions, () => true),
        templates: mergeById(s.templates, templates, () => true)
      })
    })
    // Drop session references to quests that don't exist after the merge.
    const known = new Set(state.quests.map((q) => q.id))
    const fixed = this.commit((s) => ({
      ...s,
      sessions: s.sessions.map((x) => ({ ...x, questIds: x.questIds.filter((id) => known.has(id)) }))
    }))
    return {
      state: fixed,
      summary: `${quests.length} quest(s), ${file.sessions.length} session(s), ${templates.length} template(s) — ${mode}`
    }
  }
}

function mergeById<T extends { id: string }>(current: T[], incoming: T[], incomingWins: (a: T, b: T) => boolean): T[] {
  const map = new Map(current.map((x) => [x.id, x]))
  for (const item of incoming) {
    const existing = map.get(item.id)
    if (!existing || incomingWins(existing, item)) map.set(item.id, item)
  }
  return [...map.values()]
}

function withPrunedReminders(s: AppState): AppState {
  return { ...s, reminders: pruneRecords(s.reminders, s.quests, s.sessions) }
}

/** Hook for future schema versions; v1 is current. Ensures built-in templates exist. */
export function migrateState(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const r = raw as Partial<AppState>
  if (Array.isArray(r.templates)) {
    const ids = new Set(r.templates.map((t) => t?.id))
    r.templates = [...BUILT_IN_TEMPLATES.filter((t) => !ids.has(t.id)), ...r.templates]
  }
  return r
}
