import type { Provenance, Quest, Session } from './schemas'
import { PRIORITY_RANK, expiresAtMs, isExpired, isOpen, remainingEffortMinutes } from './quests'
import { DAY, MINUTE } from './time'

/**
 * Transparent recommendation engine. Every recommendation carries the reasons
 * that produced it, expressed as i18n codes so the UI can explain itself.
 * It never claims a task *will* fit before expiry — only whether the user's
 * own estimate fits in the remaining time.
 */

export type Fit = 'fits' | 'tight' | 'at-risk' | 'unknown-effort' | 'no-deadline'

export type Reason =
  | { code: 'expires-in'; ms: number; source: Provenance }
  | { code: 'no-deadline' }
  | { code: 'effort'; minutes: number }
  | { code: 'effort-unknown' }
  | { code: 'priority'; priority: Quest['priority'] }
  | { code: 'fit'; fit: Fit }

export interface Recommendation {
  quest: Quest
  tier: 0 | 1 | 2
  fit: Fit
  remainingMinutes: number | null
  timeLeftMs: number | null
  reasons: Reason[]
}

/** Tier 0: known deadline within 24h. Tier 1: later known deadline. Tier 2: no deadline. */
function tierFor(timeLeftMs: number | null): 0 | 1 | 2 {
  if (timeLeftMs === null) return 2
  return timeLeftMs <= DAY ? 0 : 1
}

export function fitFor(timeLeftMs: number | null, remainingMinutes: number | null): Fit {
  if (timeLeftMs === null) return 'no-deadline'
  if (remainingMinutes === null) return 'unknown-effort'
  const need = remainingMinutes * MINUTE
  if (need > timeLeftMs) return 'at-risk'
  // Less than 50% headroom over the estimate is "tight".
  if (need * 1.5 > timeLeftMs) return 'tight'
  return 'fits'
}

export function recommend(quests: Quest[], now: Date): Recommendation[] {
  const recs: Recommendation[] = []
  for (const q of quests) {
    if (!isOpen(q) || q.planningPaused || isExpired(q, now)) continue
    const exp = expiresAtMs(q)
    const timeLeftMs = exp === null ? null : exp - now.getTime()
    const remainingMinutes = remainingEffortMinutes(q)
    const fit = fitFor(timeLeftMs, remainingMinutes)
    const reasons: Reason[] = []
    if (timeLeftMs === null) reasons.push({ code: 'no-deadline' })
    else reasons.push({ code: 'expires-in', ms: timeLeftMs, source: q.deadline.source })
    if (remainingMinutes === null) reasons.push({ code: 'effort-unknown' })
    else reasons.push({ code: 'effort', minutes: remainingMinutes })
    if (q.priority !== 'normal') reasons.push({ code: 'priority', priority: q.priority })
    reasons.push({ code: 'fit', fit })
    recs.push({ quest: q, tier: tierFor(timeLeftMs), fit, remainingMinutes, timeLeftMs, reasons })
  }
  return recs.sort(compareRecs)
}

function compareRecs(a: Recommendation, b: Recommendation): number {
  if (a.tier !== b.tier) return a.tier - b.tier
  const pr = PRIORITY_RANK[b.quest.priority] - PRIORITY_RANK[a.quest.priority]
  // Within the urgent tier, time pressure wins over priority.
  if (a.tier === 0) {
    const slackA = slack(a)
    const slackB = slack(b)
    if (slackA !== slackB) return slackA - slackB
    return pr
  }
  if (pr !== 0) return pr
  if (a.timeLeftMs !== null && b.timeLeftMs !== null && a.timeLeftMs !== b.timeLeftMs) {
    return a.timeLeftMs - b.timeLeftMs
  }
  return (a.remainingMinutes ?? Infinity) - (b.remainingMinutes ?? Infinity) || a.quest.title.localeCompare(b.quest.title)
}

/** Time left minus estimated effort; unknown effort counts as zero so the deadline still drives order. */
function slack(r: Recommendation): number {
  return (r.timeLeftMs ?? Infinity) - (r.remainingMinutes ?? 0) * MINUTE
}

export function nextRecommendation(quests: Quest[], now: Date): Recommendation | null {
  return recommend(quests, now)[0] ?? null
}

// ---------------------------------------------------------------- sessions

export function sessionEnd(s: Session): number {
  return Date.parse(s.startAt) + s.durationMinutes * MINUTE
}

export function upcomingSessions(sessions: Session[], now: Date): Session[] {
  return sessions
    .filter((s) => !s.completed && sessionEnd(s) > now.getTime())
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
}

/** The session happening now, or the next one. */
export function currentOrNextSession(sessions: Session[], now: Date): Session | null {
  return upcomingSessions(sessions, now)[0] ?? null
}

export function isSessionLive(s: Session, now: Date): boolean {
  const t = now.getTime()
  return Date.parse(s.startAt) <= t && t < sessionEnd(s)
}

/** Open quests with a known deadline that falls before the session starts. */
export function questsExpiringBefore(quests: Quest[], session: Session, now: Date): Quest[] {
  const start = Date.parse(session.startAt)
  return quests.filter((q) => {
    const exp = expiresAtMs(q)
    return isOpen(q) && exp !== null && exp > now.getTime() && exp < start
  })
}

/** Sum of known estimates in the session plus the count of quests with unknown effort. */
export function sessionLoad(session: Session, quests: Quest[]): { minutes: number; unknown: number } {
  let minutes = 0
  let unknown = 0
  for (const id of session.questIds) {
    const q = quests.find((x) => x.id === id)
    if (!q) continue
    const m = remainingEffortMinutes(q)
    if (m === null) unknown++
    else minutes += m
  }
  return { minutes, unknown }
}

export function groupByGame(quests: Quest[]): { game: string; quests: Quest[] }[] {
  const map = new Map<string, Quest[]>()
  for (const q of quests) {
    const key = q.game.trim() || ''
    map.set(key, [...(map.get(key) ?? []), q])
  }
  return [...map.entries()]
    .map(([game, qs]) => ({ game, quests: qs }))
    .sort((a, b) => (a.game === '' ? 1 : b.game === '' ? -1 : a.game.localeCompare(b.game)))
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list
  const out = [...list]
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item as T)
  return out
}
