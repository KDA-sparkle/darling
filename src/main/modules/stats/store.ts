import { app } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  COUNT_KINDS,
  emptyTotals,
  type StatKind,
  type StatPeriod,
  type StatPoint,
  type StatServer,
  type StatTotals,
  type StatsSummary
} from '@shared/stats'

const HOUR = 3600_000
const DAY = 86_400_000
const KEEP_MS = 31 * DAY // prune buckets older than ~31 days
const MAX_SERVERS = 40 // cap the leaderboard

type Hours = Record<string, Partial<StatTotals>>
interface ServerData {
  name: string
  hours: Hours
}
interface AccountData {
  hours: Hours
  servers: Record<string, ServerData>
}
interface Persisted {
  version: 2
  accounts: Record<string, AccountData>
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
  private data: Persisted = { version: 2, accounts: {}, tracking: [] }
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  load(): void {
    try {
      if (existsSync(file())) {
        const raw = JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>
        this.data = migrate(raw)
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
    const pruneHours = (h: Hours): void => {
      for (const key of Object.keys(h)) if (Number(key) < cutoff) delete h[key]
    }
    for (const id of Object.keys(this.data.accounts)) {
      const acc = this.data.accounts[id]
      pruneHours(acc.hours)
      for (const gid of Object.keys(acc.servers)) {
        pruneHours(acc.servers[gid].hours)
        if (!Object.keys(acc.servers[gid].hours).length) delete acc.servers[gid]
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

  private account(id: string): AccountData {
    return (this.data.accounts[id] ??= { hours: {}, servers: {} })
  }

  // `amount` is 1 for a counted action; for the voice kind it is the elapsed
  // milliseconds of a voice session, so durations accumulate like counts.
  add(id: string, kind: StatKind, at: number, guildId = 'dm', guildName = 'Messages privés', amount = 1): void {
    if (!(amount > 0)) return
    const key = String(hourOf(at))
    const acc = this.account(id)
    const g = (acc.hours[key] ??= {})
    g[kind] = (g[kind] ?? 0) + amount

    const srv = (acc.servers[guildId] ??= { name: guildName, hours: {} })
    if (guildName) srv.name = guildName
    const sb = (srv.hours[key] ??= {})
    sb[kind] = (sb[kind] ?? 0) + amount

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
    const acc = this.data.accounts[id] ?? { hours: {}, servers: {} }
    const now = Date.now()
    const from = now - this.windowMs(period)
    const kinds = Object.keys(emptyTotals()) as StatKind[]

    // ---- totals + time series (global) ----
    const totals = emptyTotals()
    const hourly = period === '24h'
    const step = hourly ? HOUR : DAY
    const n = hourly ? 24 : period === '7d' ? 7 : 30
    const lastSlot = hourly ? hourOf(now) : dayFloor(now)
    const firstSlot = lastSlot - (n - 1) * step

    const series: StatPoint[] = Array.from({ length: n }, (_, i) => ({
      t: firstSlot + i * step,
      counts: emptyTotals()
    }))

    for (const [key, partial] of Object.entries(acc.hours)) {
      const hourEpoch = Number(key)
      if (hourEpoch < from) continue
      for (const k of kinds) totals[k] += partial[k] ?? 0
      const ref = hourly ? hourEpoch : dayFloor(hourEpoch)
      const idx = Math.round((ref - firstSlot) / step)
      if (idx >= 0 && idx < n) {
        const slot = series[idx].counts
        for (const k of kinds) slot[k] += partial[k] ?? 0
      }
    }

    // ---- per-server breakdown ----
    const byServer: StatServer[] = []
    for (const [guildId, srv] of Object.entries(acc.servers)) {
      const t = emptyTotals()
      let any = false
      for (const [key, partial] of Object.entries(srv.hours)) {
        if (Number(key) < from) continue
        for (const k of kinds) {
          const v = partial[k] ?? 0
          if (v) {
            t[k] += v
            any = true
          }
        }
      }
      if (any) byServer.push({ guildId, name: srv.name || guildId, totals: t })
    }
    byServer.sort((a, b) => sum(b.totals) - sum(a.totals))

    return { totals, series, byServer: byServer.slice(0, MAX_SERVERS) }
  }
}

// Rank servers by activity only; the voice duration (ms) would dwarf counts.
function sum(t: StatTotals): number {
  return COUNT_KINDS.reduce((s, k) => s + t[k], 0)
}

/** Load any stored shape into the current v2 structure. */
function migrate(raw: Record<string, unknown>): Persisted {
  const tracking = Array.isArray(raw.tracking) ? (raw.tracking as string[]) : []
  const accountsRaw = (raw.accounts as Record<string, unknown>) ?? {}
  const accounts: Record<string, AccountData> = {}
  for (const [id, val] of Object.entries(accountsRaw)) {
    if (val && typeof val === 'object' && 'hours' in (val as object)) {
      const v = val as { hours?: Hours; servers?: Record<string, ServerData> }
      accounts[id] = { hours: v.hours ?? {}, servers: v.servers ?? {} }
    } else {
      // legacy v1: the value WAS the hour map
      accounts[id] = { hours: (val as Hours) ?? {}, servers: {} }
    }
  }
  return { version: 2, accounts, tracking }
}
