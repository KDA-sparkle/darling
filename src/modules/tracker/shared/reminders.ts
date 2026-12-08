import type { Quest, ReminderRecord, Session, Settings } from './schemas'
import { sessionEnd } from './planner'
import { MINUTE, isInQuietHours } from './time'

/**
 * Reminder scheduling. Reminders are derived (not stored) from quests and sessions;
 * only their delivery state is persisted, keyed by a stable id, which is what
 * prevents duplicates across restarts.
 */

export interface ReminderSpec {
  key: string
  kind: 'expiry' | 'session'
  refId: string
  /** Minutes before the event (0 for session start). */
  offsetMinutes: number
  fireAt: number
  /** Expiry instant or session start. */
  eventAt: number
  /** After this instant the reminder is pointless (expiry, or session end). */
  staleAt: number
  label: string
}

export function reminderKey(kind: ReminderSpec['kind'], refId: string, eventAtIso: string, offsetMinutes: number): string {
  // Event time is part of the key so editing a deadline schedules fresh reminders.
  return `${kind}:${refId}:${eventAtIso}:${offsetMinutes}`
}

type QuestLike = Pick<Quest, 'id' | 'title' | 'deadline' | 'notificationsEnabled' | 'customReminderMinutes' | 'status'>

export function computeReminders(
  quests: QuestLike[],
  sessions: Session[],
  settings: Settings
): ReminderSpec[] {
  const out: ReminderSpec[] = []
  for (const q of quests) {
    // Only schedule expiration reminders for a known deadline.
    if (!q.notificationsEnabled || !q.deadline.expiresAt || q.status === 'claimed' || q.status === 'awaiting-claim') continue
    const eventAt = Date.parse(q.deadline.expiresAt)
    const offsets = [...new Set([...settings.notifications.defaultReminderMinutes, ...q.customReminderMinutes])]
    for (const off of offsets) {
      out.push({
        key: reminderKey('expiry', q.id, q.deadline.expiresAt, off),
        kind: 'expiry',
        refId: q.id,
        offsetMinutes: off,
        fireAt: eventAt - off * MINUTE,
        eventAt,
        staleAt: eventAt,
        label: q.title
      })
    }
  }
  if (settings.notifications.sessionStartReminder) {
    for (const s of sessions) {
      if (s.completed || !s.notify) continue
      const eventAt = Date.parse(s.startAt)
      out.push({
        key: reminderKey('session', s.id, s.startAt, 0),
        kind: 'session',
        refId: s.id,
        offsetMinutes: 0,
        fireAt: eventAt,
        eventAt,
        staleAt: sessionEnd(s),
        label: s.title
      })
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt)
}

export interface DueResult {
  fire: ReminderSpec[]
  /** Reminders to record as missed/superseded so they are never shown. */
  skip: ReminderSpec[]
  /** True when due reminders are being held back by quiet hours. */
  deferredByQuietHours: boolean
}

/**
 * Decide which reminders to deliver now.
 * - handled/missed/fired reminders never fire again (duplicate prevention)
 * - snoozed reminders fire again once the snooze ends
 * - a reminder whose event has passed is skipped (never "expires soon" after expiry)
 * - if several reminders for the same event are overdue (app was closed), only the
 *   latest one fires and the rest are skipped
 * - quiet hours defer delivery without dropping anything
 */
export function dueReminders(
  specs: ReminderSpec[],
  records: Record<string, ReminderRecord>,
  now: Date,
  settings: Settings,
  timeZone: string
): DueResult {
  const t = now.getTime()
  const candidates: ReminderSpec[] = []
  const skip: ReminderSpec[] = []
  for (const s of specs) {
    const rec = records[s.key]
    if (rec && rec.status !== 'snoozed') continue
    const due = rec?.status === 'snoozed' ? Date.parse(rec.snoozeUntil ?? rec.at) <= t : s.fireAt <= t
    if (!due) continue
    if (t >= s.staleAt) {
      skip.push(s)
      continue
    }
    candidates.push(s)
  }
  const byEvent = new Map<string, ReminderSpec[]>()
  for (const c of candidates) {
    const k = `${c.kind}:${c.refId}:${c.eventAt}`
    byEvent.set(k, [...(byEvent.get(k) ?? []), c])
  }
  const fire: ReminderSpec[] = []
  for (const group of byEvent.values()) {
    group.sort((a, b) => b.fireAt - a.fireAt)
    const [latest, ...older] = group
    fire.push(latest!)
    skip.push(...older)
  }
  if (!settings.notifications.enabled) {
    return { fire: [], skip: [...skip, ...fire], deferredByQuietHours: false }
  }
  const q = settings.notifications.quietHours
  if (fire.length && q.enabled && isInQuietHours(now, q.start, q.end, timeZone)) {
    return { fire: [], skip, deferredByQuietHours: true }
  }
  return { fire: fire.sort((a, b) => a.fireAt - b.fireAt), skip, deferredByQuietHours: false }
}

export type ReminderView = ReminderSpec & {
  state: 'upcoming' | 'fired' | 'snoozed' | 'handled' | 'missed'
  record: ReminderRecord | null
}

/** Reminders for the Notifications page: unresolved fired/snoozed plus upcoming ones. */
export function reminderViews(specs: ReminderSpec[], records: Record<string, ReminderRecord>, now: Date): ReminderView[] {
  const t = now.getTime()
  return specs
    .map((s): ReminderView => {
      const rec = records[s.key] ?? null
      return { ...s, record: rec, state: rec ? rec.status : 'upcoming' }
    })
    .filter((v) => (v.state === 'upcoming' ? v.staleAt > t : v.state === 'fired' || v.state === 'snoozed'))
}

/**
 * Drop delivery records whose event no longer exists (deleted quest/session, changed
 * deadline or start time). Records survive toggling notifications or statuses, so
 * re-enabling never re-delivers a reminder that was already shown.
 */
export function pruneRecords(
  records: Record<string, ReminderRecord>,
  quests: Pick<Quest, 'id' | 'deadline'>[],
  sessions: Pick<Session, 'id' | 'startAt'>[]
): Record<string, ReminderRecord> {
  const live = new Set<string>()
  for (const q of quests) if (q.deadline.expiresAt) live.add(`expiry:${q.id}:${q.deadline.expiresAt}:`)
  for (const s of sessions) live.add(`session:${s.id}:${s.startAt}:`)
  return Object.fromEntries(
    Object.entries(records).filter(([k]) => live.has(k.slice(0, k.lastIndexOf(':') + 1)))
  )
}
