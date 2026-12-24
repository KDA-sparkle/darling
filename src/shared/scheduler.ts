// Contract for the Message Scheduler, schedules messages to be sent later via
// a selfbot account, by REST (POST /channels/{id}/messages). One-time, daily at
// a time, or every N minutes. Fires only while Darling is running. Against
// Discord's ToS (selfbot) → needsToken:true. The user's OWN accounts only.
// A job can also be a reminder: a desktop notification on this PC, which needs
// no account and sends nothing to Discord.

export type SchedKind = 'once' | 'daily' | 'interval'

export type SchedType = 'message' | 'reminder'
export const SCHED_TYPES: SchedType[] = ['message', 'reminder']

export interface SchedJob {
  id: string
  /** Missing on jobs saved before reminders existed: those are messages. */
  type?: SchedType
  accountId: string
  accountLabel: string // snapshot of the vault label, for display
  /** The snowflake to send to: a channel id, or a user id when target='user'. */
  channelId: string
  /** 'channel' (default/legacy): channelId is a channel. 'user': channelId is a
   *  member id and a DM channel is opened automatically before sending. */
  target?: 'channel' | 'user'
  content: string
  kind: SchedKind
  /** once: epoch ms of the single send. */
  when: number | null
  /** daily: 'HH:MM' local time. */
  time: string | null
  /** interval: minutes between sends. */
  intervalMin: number | null
  enabled: boolean
  nextRun: number | null
  lastRun: number | null
  lastStatus: 'ok' | 'error' | null
  lastError: string | null
  runs: number
}

export interface SchedState {
  jobs: SchedJob[]
}

export const SCH = {
  getState: 'sch:getState',
  save: 'sch:save',
  remove: 'sch:remove',
  toggle: 'sch:toggle',
  runNow: 'sch:runNow',
  event: 'sch:event'
} as const

export interface SchApi {
  getState(): Promise<SchedState>
  save(job: Partial<SchedJob>): Promise<SchedState>
  remove(id: string): Promise<SchedState>
  toggle(id: string): Promise<SchedState>
  runNow(id: string): Promise<{ ok: boolean; error?: string }>
  onEvent(cb: (s: SchedState) => void): () => void
}

/** Next run timestamp for a job, from a given time. null = nothing to schedule. */
export function computeNextRun(job: SchedJob, from: number): number | null {
  if (!job.enabled) return null
  if (job.kind === 'once') {
    return job.when && job.when > from ? job.when : job.when ?? null
  }
  if (job.kind === 'daily') {
    if (!job.time) return null
    const [h, m] = job.time.split(':').map((n) => parseInt(n, 10))
    if (Number.isNaN(h) || Number.isNaN(m)) return null
    const d = new Date(from)
    d.setHours(h, m, 0, 0)
    if (d.getTime() <= from) d.setDate(d.getDate() + 1)
    return d.getTime()
  }
  if (job.kind === 'interval') {
    const min = job.intervalMin && job.intervalMin > 0 ? job.intervalMin : null
    if (!min) return null
    const base = job.lastRun ?? from
    const next = base + min * 60_000
    return next > from ? next : from + min * 60_000
  }
  return null
}

export function describeSchedule(job: SchedJob): string {
  if (job.kind === 'once') return job.when ? new Date(job.when).toLocaleString() : '-'
  if (job.kind === 'daily') return `${job.time ?? '-'}`
  if (job.kind === 'interval') return job.intervalMin ? `~${job.intervalMin} min` : '-'
  return '-'
}
