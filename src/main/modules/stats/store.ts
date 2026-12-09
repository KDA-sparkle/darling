import { app } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  emptyTotals,
  type StatKind,
  type StatPeriod,
  type StatPoint,
  type StatTotals,
  type StatsSummary
} from '@shared/stats'

const HOUR = 3600_000
const DAY = 86_400_000
const KEEP_MS = 31 * DAY // prune buckets older than ~31 days

interface Persisted {
  version: 1
  // accountId -> hourEpoch(string) -> partial counts
  accounts: Record<string, Record<string, Partial<StatTotals>>>
  tracking: string[]
}

function dir(): string {
  const d = join(app.getPath('userData'), 'stats')
  try {
    mkdirSync(d, { recursive: true })
  } catch {
    /* best-effort */
  }
  return d
}
function file(): string {
  return join(dir(), 'counts.json')
}

function hourOf(ts: number): number {
  return Math.floor(ts / HOUR) * HOUR
}
function dayFloor(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export class StatsStore {
  private data: Persisted = { version: 1, accounts: {}, tracking: [] }
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  load(): void {
    try {
      if (existsSync(file())) {
        const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Persisted>
        if (raw && raw.accounts) {
          this.data = {
            version: 1,
            accounts: raw.accounts,
            tracking: Array.isArray(raw.tracking) ? raw.tracking : []
          }
        }
      }
    } catch {
      /* start fresh on a corrupt file */
    }
    this.prune()
  }

  private scheduleSave(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.saveNow()
    }, 2000)
  }

  saveNow(): void {
    try {
      writeFileSync(file(), JSON.stringify(this.data), 'utf8')
    } catch {
      /* best-effort */
    }
  }

  private prune(): void {
    const cutoff = hourOf(Date.now() - KEEP_MS)
    for (const id of Object.keys(this.data.accounts)) {
      const buckets = this.data.accounts[id]
      for (const key of Object.keys(buckets)) {
        if (Number(key) < cutoff) delete buckets[key]
      }
    }
  }

  tracking(): string[] {
    return [...this.data.tracking]
  }
  setTracking(ids: string[]): void {
    this.data.tracking = [...new Set(ids)]
    this.scheduleSave()
  }

  add(id: string, kind: StatKind, at: number): void {
    const key = String(hourOf(at))
    const acc = (this.data.accounts[id] ??= {})
    const bucket = (acc[key] ??= {})
    bucket[kind] = (bucket[kind] ?? 0) + 1
    this.scheduleSave()
  }

  reset(id: string): void {
    delete this.data.accounts[id]
    this.saveNow()
  }

  private windowMs(p: StatPeriod): number {
    return p === '24h' ? DAY : p === '7d' ? 7 * DAY : 30 * DAY
  }

  summary(id: string, period: StatPeriod): StatsSummary {
    const buckets = this.data.accounts[id] ?? {}
    const now = Date.now()
    const from = now - this.windowMs(period)

    const totals = emptyTotals()
    const kinds = Object.keys(totals) as StatKind[]

    // Series layout: 24h → 24 hourly points; 7d → 7 daily; 30d → 30 daily.
    const hourly = period === '24h'
    const step = hourly ? HOUR : DAY
    const n = hourly ? 24 : period === '7d' ? 7 : 30
    const lastSlot = hourly ? hourOf(now) : dayFloor(now)
    const firstSlot = lastSlot - (n - 1) * step

    const series: StatPoint[] = Array.from({ length: n }, (_, i) => ({
      t: firstSlot + i * step,
      counts: emptyTotals()
    }))

    for (const [key, partial] of Object.entries(buckets)) {
      const hourEpoch = Number(key)
      if (hourEpoch < from) continue
      // totals over the window
      for (const k of kinds) totals[k] += partial[k] ?? 0
      // series slot
      const ref = hourly ? hourEpoch : dayFloor(hourEpoch)
      const idx = Math.round((ref - firstSlot) / step)
      if (idx >= 0 && idx < n) {
        const slot = series[idx].counts
        for (const k of kinds) slot[k] += partial[k] ?? 0
      }
    }

    return { totals, series }
  }
}
