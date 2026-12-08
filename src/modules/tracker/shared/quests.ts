import type { Priority, Quest, QuestCategory, QuestStatus } from './schemas'
import { HOUR, isSameLocalDay } from './time'

export type UrgencyBucket = 'expired' | 'soon' | 'today' | 'later' | 'none'

/** Quests the user is still working on (not claimed and not waiting on a manual claim). */
export function isOpen(q: Quest): boolean {
  return q.status === 'not-started' || q.status === 'in-progress'
}

/** Anything not yet fully claimed is considered active. */
export function isActive(q: Quest): boolean {
  return q.status !== 'claimed'
}

export function expiresAtMs(q: Pick<Quest, 'deadline'>): number | null {
  return q.deadline.expiresAt ? Date.parse(q.deadline.expiresAt) : null
}

export function isExpired(q: Pick<Quest, 'deadline'>, now: Date): boolean {
  const exp = expiresAtMs(q)
  return exp !== null && exp <= now.getTime()
}

/**
 * Deadline grouping for the Urgency Radar. Unknown deadlines are always "none";
 * a deadline is never inferred.
 */
export function urgencyBucket(
  q: Pick<Quest, 'deadline'>,
  now: Date,
  timeZone: string,
  soonThresholdHours: number
): UrgencyBucket {
  const exp = expiresAtMs(q)
  if (exp === null) return 'none'
  const left = exp - now.getTime()
  if (left <= 0) return 'expired'
  if (left <= soonThresholdHours * HOUR) return 'soon'
  if (isSameLocalDay(new Date(exp), now, timeZone)) return 'today'
  return 'later'
}

export function groupByUrgency(
  quests: Quest[],
  now: Date,
  timeZone: string,
  soonThresholdHours: number
): Record<UrgencyBucket, Quest[]> {
  const out: Record<UrgencyBucket, Quest[]> = { expired: [], soon: [], today: [], later: [], none: [] }
  for (const q of quests) out[urgencyBucket(q, now, timeZone, soonThresholdHours)].push(q)
  for (const k of Object.keys(out) as UrgencyBucket[]) out[k].sort(byDeadline)
  return out
}

export function byDeadline(a: Quest, b: Quest): number {
  const ea = expiresAtMs(a)
  const eb = expiresAtMs(b)
  if (ea === eb) return a.title.localeCompare(b.title)
  if (ea === null) return 1
  if (eb === null) return -1
  return ea - eb
}

export const PRIORITY_RANK: Record<Priority, number> = { critical: 3, high: 2, normal: 1, low: 0 }

/** Local checklist completion — personal planning only, never Discord progress. */
export function checklistProgress(q: Pick<Quest, 'objectives'>): { done: number; total: number; percent: number } {
  const total = q.objectives.length
  const done = q.objectives.filter((o) => o.done).length
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

/**
 * Remaining planned effort in minutes, from the user's own estimates.
 * Uses per-objective estimates when every open objective has one; otherwise
 * scales the quest-level estimate by the share of open objectives. Null = unknown.
 */
export function remainingEffortMinutes(q: Pick<Quest, 'objectives' | 'estimatedMinutes'>): number | null {
  const open = q.objectives.filter((o) => !o.done)
  if (q.objectives.length > 0 && open.length === 0) return 0
  if (open.length > 0 && open.every((o) => o.estimateMinutes !== null)) {
    return open.reduce((s, o) => s + (o.estimateMinutes ?? 0), 0)
  }
  if (q.estimatedMinutes === null) return null
  if (q.objectives.length === 0) return q.estimatedMinutes
  return Math.round((q.estimatedMinutes * open.length) / q.objectives.length)
}

// ------------------------------------------------------------------ filters

export type SortKey = 'deadline' | 'priority' | 'title' | 'updated' | 'effort'

export interface QuestFilter {
  search: string
  status: QuestStatus | 'all' | 'active'
  category: QuestCategory | 'all'
  tag: string | null
  favoritesOnly: boolean
  bucket: UrgencyBucket | 'all'
  sort: SortKey
}

export const DEFAULT_FILTER: QuestFilter = {
  search: '',
  status: 'active',
  category: 'all',
  tag: null,
  favoritesOnly: false,
  bucket: 'all',
  sort: 'deadline'
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function matchesSearch(q: Quest, search: string): boolean {
  const needle = normalize(search.trim())
  if (!needle) return true
  const hay = normalize([q.title, q.game, q.partner, q.reward.name, ...q.tags].join(' '))
  return needle.split(/\s+/).every((w) => hay.includes(w))
}

export function filterQuests(
  quests: Quest[],
  f: QuestFilter,
  now: Date,
  timeZone: string,
  soonThresholdHours: number
): Quest[] {
  const list = quests.filter((q) => {
    if (f.status === 'active' ? !isActive(q) : f.status !== 'all' && q.status !== f.status) return false
    if (f.category !== 'all' && q.category !== f.category) return false
    if (f.tag && !q.tags.includes(f.tag)) return false
    if (f.favoritesOnly && !q.favorite) return false
    if (f.bucket !== 'all' && urgencyBucket(q, now, timeZone, soonThresholdHours) !== f.bucket) return false
    return matchesSearch(q, f.search)
  })
  return sortQuests(list, f.sort)
}

export function sortQuests(list: Quest[], key: SortKey): Quest[] {
  const out = [...list]
  switch (key) {
    case 'deadline':
      return out.sort(byDeadline)
    case 'priority':
      return out.sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || byDeadline(a, b))
    case 'title':
      return out.sort((a, b) => a.title.localeCompare(b.title))
    case 'updated':
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    case 'effort':
      return out.sort((a, b) => {
        const ea = remainingEffortMinutes(a)
        const eb = remainingEffortMinutes(b)
        if (ea === eb) return byDeadline(a, b)
        if (ea === null) return 1
        if (eb === null) return -1
        return ea - eb
      })
  }
}

export function allTags(quests: Quest[]): string[] {
  return [...new Set(quests.flatMap((q) => q.tags))].sort((a, b) => a.localeCompare(b))
}

export function requirementsText(q: Quest): string {
  const lines = [q.title, q.game && `Game: ${q.game}`, q.requirements, ...q.objectives.map((o) => `- ${o.text}`)]
  return lines.filter(Boolean).join('\n')
}
