import { translate } from '@tracker-shared/i18n'
import { computeReminders, dueReminders, type ReminderSpec } from '@tracker-shared/reminders'
import type { AppState, RecentReminder, ReminderRecord, Settings } from '@tracker-shared/schemas'
import { formatCountdown, systemTimeZone } from '@tracker-shared/time'
import type { AppStateService } from './state'

export type Notifier = (title: string, body: string) => boolean

/** Notification text. Deliberately says "approaching expiration", never "reward earned". */
export function reminderMessage(
  spec: ReminderSpec,
  state: Pick<AppState, 'quests'>,
  settings: Settings,
  now: Date
): { title: string; body: string } {
  const lang = settings.language
  const left = formatCountdown(spec.eventAt - now.getTime())
  if (spec.kind === 'session') {
    return {
      title: translate(lang, 'notif.session.title'),
      body: translate(lang, 'notif.session.body', { title: spec.label || translate(lang, 'planner.untitledSession') })
    }
  }
  const q = state.quests.find((x) => x.id === spec.refId)
  const source = translate(lang, q?.deadline.source === 'verified' ? 'prov.adj.verified' : 'prov.adj.manual')
  return {
    title: translate(lang, 'notif.expiry.title', { left }),
    body: translate(lang, 'notif.expiry.body', { title: spec.label, left, source })
  }
}

export class ReminderScheduler {
  lastTick: Date | null = null
  lastError: string | null = null
  deferredByQuietHours = false
  deliveredThisRun = 0
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly svc: AppStateService,
    private readonly notify: Notifier,
    private readonly now: () => Date = () => new Date(),
    private readonly timeZone: () => string = systemTimeZone
  ) {}

  get running(): boolean {
    return this.timer !== null
  }

  tick(): ReminderSpec[] {
    const now = this.now()
    try {
      const state = this.svc.get()
      const specs = computeReminders(state.quests, state.sessions, state.settings)
      const due = dueReminders(specs, state.reminders, now, state.settings, this.timeZone())
      this.deferredByQuietHours = due.deferredByQuietHours
      const records: Record<string, ReminderRecord> = {}
      const recent: RecentReminder[] = []
      const at = now.toISOString()
      for (const s of due.skip) records[s.key] = { status: 'missed', at, snoozeUntil: null }
      for (const s of due.fire) {
        const msg = reminderMessage(s, state, state.settings, now)
        // Record as fired even if the OS refused to display it, to avoid a retry storm.
        this.notify(msg.title, msg.body)
        records[s.key] = { status: 'fired', at, snoozeUntil: null }
        recent.push({ key: s.key, title: msg.title, body: msg.body, firedAt: at })
      }
      if (Object.keys(records).length) this.svc.setReminderRecords(records, recent.reverse())
      this.deliveredThisRun += due.fire.length
      this.lastTick = now
      this.lastError = null
      return due.fire
    } catch (err) {
      this.lastError = (err as Error).message
      return []
    }
  }

  start(intervalMs = 30_000): void {
    this.stop()
    this.tick()
    this.timer = setInterval(() => this.tick(), intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
