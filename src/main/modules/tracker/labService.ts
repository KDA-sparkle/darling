import {
  advanceClock,
  emptyLabState,
  fixtureFromState,
  labReminderSettings,
  loadScenario,
  progressTick,
  setClock,
  SIM_LABEL,
  stateFromFixture,
  withLog
} from '@tracker-shared/lab'
import { computeReminders, dueReminders } from '@tracker-shared/reminders'
import { LabFixtureSchema, LabStateSchema, type LabFixture, type LabQuest, type LabState } from '@tracker-shared/schemas'
import { formatCountdown } from '@tracker-shared/time'
import { JsonStore } from './store'
import type { Notifier } from './scheduler'

/**
 * Lab Mode backend. Owns its own store file and has no reference to the real
 * AppStateService, so simulated data cannot leak into real quests.
 */
export class LabService {
  readonly store: JsonStore<typeof LabStateSchema>
  private listeners = new Set<(s: LabState) => void>()

  constructor(
    filePath: string,
    private readonly notify: Notifier
  ) {
    this.store = new JsonStore(filePath, LabStateSchema, () => emptyLabState())
  }

  get(): LabState {
    return this.store.get()
  }

  onChange(fn: (s: LabState) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: LabState): LabState {
    const saved = this.store.set(next)
    for (const l of this.listeners) l(saved)
    return saved
  }

  saveQuest(q: LabQuest): LabState {
    const s = this.get()
    const exists = s.quests.some((x) => x.id === q.id)
    const quest: LabQuest = { ...q, simulation: true, updatedAt: s.simNow }
    return this.commit(
      withLog(
        { ...s, quests: exists ? s.quests.map((x) => (x.id === q.id ? quest : x)) : [...s.quests, quest] },
        `${exists ? 'Updated' : 'Created'} synthetic quest "${q.title}"`
      )
    )
  }

  deleteQuest(id: string): LabState {
    const s = this.get()
    return this.commit(withLog({ ...s, quests: s.quests.filter((q) => q.id !== id) }, 'Deleted synthetic quest'))
  }

  setClock(simNow: string): LabState {
    return this.commit(this.evaluateReminders(setClock(this.get(), simNow)))
  }

  advance(minutes: number): LabState {
    return this.commit(this.evaluateReminders(advanceClock(this.get(), minutes)))
  }

  progressTick(): LabState {
    return this.commit(progressTick(this.get()))
  }

  reset(): LabState {
    return this.commit(withLog(emptyLabState(), 'Simulation reset'))
  }

  loadScenario(id: string): LabState {
    return this.commit(loadScenario(id))
  }

  exportFixture(name = 'Lab export'): LabFixture {
    return fixtureFromState(this.get(), name)
  }

  importFixture(raw: unknown): LabState {
    return this.commit(stateFromFixture(LabFixtureSchema.parse(raw)))
  }

  /** Show a SIMULATION-labelled notification for a synthetic quest. */
  testNotification(id: string): { shown: boolean; deferredByQuietHours: boolean } {
    const s = this.get()
    const q = s.quests.find((x) => x.id === id)
    if (!q) throw new Error('Unknown synthetic quest')
    const left = q.deadline.expiresAt ? formatCountdown(Date.parse(q.deadline.expiresAt) - Date.parse(s.simNow)) : '-'
    const shown = this.notify(`[${SIM_LABEL}] ${q.title}`, `${SIM_LABEL}: test reminder. Simulated time left: ${left}. Not a real Discord quest.`)
    this.commit(withLog(s, `Test notification for "${q.title}"`))
    return { shown, deferredByQuietHours: false }
  }

  /** Run the real reminder logic against simulated time, delivering SIMULATION notifications. */
  private evaluateReminders(s: LabState): LabState {
    const settings = labReminderSettings()
    const specs = computeReminders(s.quests, [], settings)
    const now = new Date(s.simNow)
    const due = dueReminders(specs, s.reminders, now, settings, 'UTC')
    if (!due.fire.length && !due.skip.length) return s
    const reminders = { ...s.reminders }
    for (const r of due.skip) reminders[r.key] = { status: 'missed', at: s.simNow, snoozeUntil: null }
    let next: LabState = { ...s, reminders }
    for (const r of due.fire) {
      reminders[r.key] = { status: 'fired', at: s.simNow, snoozeUntil: null }
      const left = formatCountdown(r.eventAt - now.getTime())
      this.notify(`[${SIM_LABEL}] Expires in ${left}`, `${SIM_LABEL}: "${r.label}" is approaching its simulated expiration.`)
      next = withLog(next, `Reminder fired (${r.offsetMinutes} min before): "${r.label}"`)
    }
    if (due.skip.length) next = withLog(next, `${due.skip.length} reminder(s) skipped (superseded or expired)`)
    return { ...next, reminders }
  }
}
