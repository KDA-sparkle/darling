import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Send, Eye, Smile, Heart, AtSign, DoorOpen, Play, Square, RotateCcw, ShieldAlert, Download, Server, Volume2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, EmptyState } from '../components/ui'
import {
  COUNT_KINDS,
  VOICE_KIND,
  emptyTotals,
  formatVoiceMs,
  type StatAccount,
  type StatKind,
  type StatPeriod,
  type StatTotals,
  type StatsSummary
} from '@shared/stats'

type Metric = 'all' | StatKind

const KIND_ICON: Record<StatKind, typeof Send> = {
  sent: Send,
  seen: Eye,
  reacted: Smile,
  reactionIn: Heart,
  ping: AtSign,
  serverJoin: DoorOpen,
  voice: Volume2
}

const PERIODS: StatPeriod[] = ['24h', '7d', '30d']

// Kinds overlaid as separate lines when the "All" metric is selected.
const MULTI: StatKind[] = ['sent', 'seen', 'reacted', 'ping']
const LINE_COLOR: Record<string, string> = {
  sent: 'var(--accent)',
  seen: 'var(--info)',
  reacted: 'var(--ok)',
  reactionIn: 'var(--warn)',
  ping: 'var(--danger)',
  serverJoin: 'var(--muted)'
}

export function StatsPage(): ReactNode {
  const { t } = useApp()
  const [accounts, setAccounts] = useState<StatAccount[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [period, setPeriod] = useState<StatPeriod>('24h')
  const [summary, setSummary] = useState<StatsSummary>({ totals: emptyTotals(), series: [], byServer: [] })
  const [metric, setMetric] = useState<Metric>('all')
  const [busy, setBusy] = useState(false)

  const current = accounts.find((a) => a.id === selected) ?? null

  const refreshAccounts = useCallback(async (): Promise<StatAccount[]> => {
    const list = await window.stats.list()
    setAccounts(list)
    setSelected((cur) => cur ?? list[0]?.id ?? null)
    return list
  }, [])

  const loadSummary = useCallback(async (): Promise<void> => {
    if (!selected) return
    setSummary(await window.stats.summary(selected, period))
  }, [selected, period])

  // initial + live account updates
  useEffect(() => {
    void refreshAccounts()
    const off = window.stats.onAccounts(setAccounts)
    return off
  }, [refreshAccounts])

  // summary on account / period change
  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  // live counts: refetch (throttled) when the selected account ticks
  const tickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const off = window.stats.onTick((id) => {
      if (id !== selected) return
      if (tickTimer.current) return
      tickTimer.current = setTimeout(() => {
        tickTimer.current = null
        void loadSummary()
      }, 1500)
    })
    return () => {
      off()
      if (tickTimer.current) clearTimeout(tickTimer.current)
      tickTimer.current = null
    }
  }, [selected, loadSummary])

  const toggleTracking = async (): Promise<void> => {
    if (!current) return
    setBusy(true)
    try {
      const list = current.tracking
        ? await window.stats.stop(current.id)
        : await window.stats.start(current.id)
      setAccounts(list)
    } finally {
      setBusy(false)
    }
  }

  const reset = async (): Promise<void> => {
    if (!current) return
    await window.stats.reset(current.id)
    void loadSummary()
  }

  if (!accounts.length) {
    return (
      <div className="space-y-5">
        <Header />
        <Card>
          <EmptyState text={t('stats.noAccounts')} />
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <Header />

      {/* account + period controls */}
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selected ?? ''}
            onChange={(e) => setSelected(e.target.value)}
            className="min-w-[180px] rounded-lg border border-line/20 bg-raised/50 px-3 py-2 text-[13px] text-ink outline-none focus:border-accent/40"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (@${a.username})` : ''}
              </option>
            ))}
          </select>

          {current && <LinkBadge account={current} t={t} />}

          <div className="ml-auto flex items-center gap-2">
            <Segmented
              value={period}
              onChange={(v) => setPeriod(v as StatPeriod)}
              options={PERIODS.map((p) => ({ value: p, label: t(`stats.period.${p}`) }))}
            />
            <button
              className={cx('btn-primary', current?.tracking && 'bg-danger/80 hover:bg-danger')}
              disabled={busy}
              onClick={toggleTracking}
            >
              {current?.tracking ? <Square className="size-4" /> : <Play className="size-4" />}
              {current?.tracking ? t('stats.stop') : t('stats.start')}
            </button>
            <button className="btn-quiet" onClick={reset} title={t('stats.reset')}>
              <RotateCcw className="size-4" />
            </button>
          </div>
        </div>
        {current?.error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-danger/25 bg-danger/[0.07] px-3 py-2 text-[12.5px] text-danger">
            <ShieldAlert className="size-4" /> {current.error}
          </div>
        )}
        {!current?.tracking && !current?.error && (
          <p className="mt-3 text-[12px] text-faint">{t('stats.offHint')}</p>
        )}
      </Card>

      {/* tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile
          active={metric === 'all'}
          onClick={() => setMetric('all')}
          icon={<Activity className="size-4" />}
          label={t('stats.kind.all')}
          value={sumTotals(summary.totals)}
        />
        {COUNT_KINDS.map((k) => {
          const Icon = KIND_ICON[k]
          return (
            <Tile
              key={k}
              active={metric === k}
              onClick={() => setMetric(k)}
              icon={<Icon className="size-4" />}
              label={t(`stats.kind.${k}`)}
              value={summary.totals[k]}
            />
          )
        })}
        {/* Voice time is a duration, not a count: its own read-only tile. */}
        <VoiceTile label={t('stats.voiceTime')} ms={summary.totals[VOICE_KIND]} />
      </div>

      {/* chart */}
      <Card>
        <SectionTitle title={t('stats.chart.title')} hint={t(`stats.kind.${metric}`)} />
        <Chart series={summary.series} metric={metric} period={period} />
      </Card>

      {/* per-server leaderboard */}
      <Card>
        <div className="mb-4 flex items-center justify-between gap-3">
          <SectionTitle title={t('stats.byServer')} hint={t(`stats.kind.${metric}`)} />
          <button
            className="btn-quiet shrink-0"
            disabled={summary.byServer.length === 0}
            onClick={() => exportCsv(current?.label ?? 'compte', period, summary.byServer)}
          >
            <Download className="size-4" /> {t('stats.export')}
          </button>
        </div>
        <ServerBoard byServer={summary.byServer} metric={metric} />
      </Card>
    </div>
  )
}

function ServerBoard({ byServer, metric }: { byServer: StatsSummary['byServer']; metric: Metric }): ReactNode {
  const { t } = useApp()
  const valueOf = (tot: StatTotals): number => (metric === 'all' ? sumTotals(tot) : tot[metric])

  const ranked = useMemo(
    () => [...byServer].map((s) => ({ ...s, v: valueOf(s.totals) })).filter((s) => s.v > 0).sort((a, b) => b.v - a.v),
    [byServer, metric]
  )
  if (!ranked.length) return <EmptyState icon={<Server className="size-6" />} text={t('stats.byServerEmpty')} />
  const max = Math.max(1, ...ranked.map((s) => s.v))

  return (
    <div className="space-y-1.5">
      {ranked.map((s, i) => (
        <div key={s.guildId} className="flex items-center gap-3">
          <span className="w-5 shrink-0 text-right text-[11px] font-semibold text-faint">{i + 1}</span>
          <span className="w-[160px] shrink-0 truncate text-[12.5px] text-ink" title={s.name}>
            {s.name}
          </span>
          <div className="relative h-4 flex-1 overflow-hidden rounded bg-white/[0.04]">
            <div
              className="absolute inset-y-0 left-0 rounded bg-accent/70"
              style={{ width: `${Math.max(3, (s.v / max) * 100)}%` }}
            />
          </div>
          <span className="w-12 shrink-0 text-right text-[12px] font-semibold text-ink">{fmt(s.v)}</span>
        </div>
      ))}
    </div>
  )
}

function exportCsv(account: string, period: StatPeriod, byServer: StatsSummary['byServer']): void {
  const kinds: StatKind[] = ['sent', 'seen', 'reacted', 'reactionIn', 'ping', 'serverJoin']
  const header = ['server', ...kinds, 'total', 'voice'].join(',')
  const esc = (s: string): string => `"${s.replace(/"/g, '""')}"`
  const rows = byServer.map((s) =>
    [esc(s.name), ...kinds.map((k) => s.totals[k]), sumTotals(s.totals), esc(formatVoiceMs(s.totals[VOICE_KIND]))].join(',')
  )
  const csv = [header, ...rows].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `darling-stats-${account}-${period}.csv`.replace(/[^\w.-]+/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Header(): ReactNode {
  const { t } = useApp()
  return (
    <div>
      <h1 className="text-[22px] font-bold text-ink">{t('mod.stats.name')}</h1>
      <p className="mt-1 text-[13px] text-muted">{t('stats.subtitle')}</p>
    </div>
  )
}

function LinkBadge({ account, t }: { account: StatAccount; t: (k: string) => string }): ReactNode {
  const tone =
    account.link === 'online'
      ? 'border-ok/30 bg-ok/10 text-ok'
      : account.link === 'connecting'
        ? 'border-info/30 bg-info/10 text-info'
        : account.link === 'error'
          ? 'border-danger/30 bg-danger/10 text-danger'
          : 'border-line/20 bg-white/5 text-faint'
  return (
    <span className={cx('chip inline-flex items-center gap-1.5', tone)}>
      <span className={cx('size-1.5 rounded-full', account.link === 'online' ? 'bg-ok animate-pulse' : 'bg-current')} />
      {t(`stats.link.${account.link}`)}
    </span>
  )
}

function Tile({
  icon,
  label,
  value,
  active,
  onClick
}: {
  icon: ReactNode
  label: string
  value: number
  active: boolean
  onClick: () => void
}): ReactNode {
  return (
    <button
      onClick={onClick}
      className={cx(
        'flex flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors',
        active
          ? 'border-accent/40 bg-accent/[0.10]'
          : 'border-line/12 bg-raised/30 hover:border-line/25 hover:bg-raised/50'
      )}
    >
      <span className={cx('flex items-center gap-1.5 text-[11px] font-medium', active ? 'text-accent' : 'text-faint')}>
        {icon} {label}
      </span>
      <span className="text-[20px] font-bold text-ink">{fmt(value)}</span>
    </button>
  )
}

function VoiceTile({ label, ms }: { label: string; ms: number }): ReactNode {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-line/12 bg-raised/30 px-3 py-2.5 text-left">
      <span className="flex items-center gap-1.5 text-[11px] font-medium text-faint">
        <Volume2 className="size-4" /> {label}
      </span>
      <span className="text-[20px] font-bold text-ink">{formatVoiceMs(ms)}</span>
    </div>
  )
}

function Chart({
  series,
  metric,
  period
}: {
  series: StatsSummary['series']
  metric: Metric
  period: StatPeriod
}): ReactNode {
  const { t } = useApp()
  const W = 760
  const H = 220
  const PAD = { l: 34, r: 12, t: 12, b: 24 }

  const multi = metric === 'all'
  const kinds: StatKind[] = multi ? MULTI : [metric]
  const n = series.length

  if (!n) return <EmptyState text={t('stats.chart.empty')} />

  const max = Math.max(1, ...series.flatMap((p) => kinds.map((k) => p.counts[k])))
  const x = (i: number): number => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, n - 1)
  const y = (v: number): number => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b)

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ v: Math.round(max * f), yy: y(max * f) }))
  const labelEvery = Math.max(1, Math.round(n / (period === '24h' ? 6 : period === '7d' ? 7 : 6)))

  const pathFor = (k: StatKind): string =>
    series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.counts[k]).toFixed(1)}`).join(' ')

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" preserveAspectRatio="none">
        <defs>
          <linearGradient id="statsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.28" />
            <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map((tk, i) => (
          <g key={i}>
            <line x1={PAD.l} y1={tk.yy} x2={W - PAD.r} y2={tk.yy} stroke="rgb(var(--line))" strokeOpacity="0.14" strokeWidth="1" />
            <text x={PAD.l - 6} y={tk.yy + 3} textAnchor="end" className="fill-current text-faint" fontSize="9">
              {fmt(tk.v)}
            </text>
          </g>
        ))}

        {!multi && (
          <path
            d={`${pathFor(metric)} L${x(n - 1).toFixed(1)},${(H - PAD.b).toFixed(1)} L${x(0).toFixed(1)},${(H - PAD.b).toFixed(1)} Z`}
            fill="url(#statsFill)"
          />
        )}

        {kinds.map((k) => (
          <path
            key={k}
            d={pathFor(k)}
            fill="none"
            stroke={`rgb(${LINE_COLOR[k]})`}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}

        {series.map((p, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={i} x={x(i)} y={H - 7} textAnchor="middle" className="fill-current text-faint" fontSize="9">
              {fmtLabel(p.t, period)}
            </text>
          ) : null
        )}
      </svg>

      {multi && (
        <div className="mt-2 flex flex-wrap gap-3 pl-8">
          {MULTI.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span className="size-2.5 rounded-sm" style={{ background: `rgb(${LINE_COLOR[k]})` }} />
              {t(`stats.kind.${k}`)}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function sumTotals(tot: StatsSummary['totals']): number {
  return COUNT_KINDS.reduce((s, k) => s + tot[k], 0)
}
function fmt(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`
  return String(n)
}
function fmtLabel(t: number, period: StatPeriod): string {
  const d = new Date(t)
  if (period === '24h') return `${String(d.getHours()).padStart(2, '0')}h`
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })
}
