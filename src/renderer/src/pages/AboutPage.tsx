import { useEffect, useRef, useState, type ReactNode, type ComponentType } from 'react'
import {
  Info,
  Cpu,
  MemoryStick,
  HardDrive,
  MonitorSmartphone,
  Clock,
  Github,
  Globe,
  MessageCircle,
  Heart,
  Coffee,
  Wallet,
  ExternalLink
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, PageHeader, SectionTitle } from '../components/ui'
import type { SysInfo } from '@shared/system'

// -------------------------------------------------------------------------
// Edit these as the real links arrive. An empty string renders the entry as
// "Soon" (disabled) instead of a broken link, so nothing broken ever ships.
const LINKS = {
  yandere: 'https://yandere.eu',
  github: 'https://github.com/KDA-sparkle',
  valyrix: 'https://valyrix.eu',
  discord: 'https://discord.gg/3B8b6ZVnR'
}
const DONATE = {
  kofi: '', // e.g. https://ko-fi.com/xxxxx
  paypal: '', // e.g. https://paypal.me/xxxxx
  crypto: '' // address or a page link
}
const HISTORY = 48 // samples kept for the live curves (~96s at 2s polling)
// -------------------------------------------------------------------------

type IconType = ComponentType<{ className?: string }>

function fmtBytes(n: number, fr: boolean): string {
  if (!Number.isFinite(n) || n <= 0) return fr ? '0 o' : '0 B'
  const units = fr ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const v = n / 1024 ** i
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

function fmtUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s % 60}s`
  return `${s % 60}s`
}

function meterClass(pct: number): string {
  return pct >= 85 ? 'bg-danger' : pct >= 65 ? 'bg-warn' : 'bg-accent'
}

function Meter({ pct }: { pct: number }): ReactNode {
  const p = Math.min(100, Math.max(0, pct))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised/70">
      <div className={cx('h-full rounded-full transition-[width] duration-500', meterClass(p))} style={{ width: `${p}%` }} />
    </div>
  )
}

/** Live sparkline from a list of 0..1 values, newest last. */
function Sparkline({ data, tone }: { data: number[]; tone: 'accent' | 'warn' | 'danger' }): ReactNode {
  const W = 100
  const H = 34
  const n = data.length
  const stroke = tone === 'danger' ? 'rgb(var(--danger))' : tone === 'warn' ? 'rgb(var(--warn))' : 'rgb(var(--accent))'
  const id = useRef(`sg-${Math.random().toString(36).slice(2)}`).current
  if (n < 2) {
    return <div className="h-[34px] w-full rounded-md bg-raised/40" />
  }
  const step = W / (HISTORY - 1)
  // right-align the series so it grows in from the left as samples arrive
  const pts = data.map((v, i) => {
    const x = W - (n - 1 - i) * step
    const y = H - Math.min(1, Math.max(0, v)) * (H - 2) - 1
    return [x, y] as const
  })
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${pts[0][0].toFixed(1)},${H} ${line} ${pts[pts.length - 1][0].toFixed(1)},${H}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[34px] w-full" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
  accent,
  children
}: {
  icon: IconType
  label: string
  value: string
  accent?: string
  children?: ReactNode
}): ReactNode {
  return (
    <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-faint">
          <Icon className="size-4" />
          <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
        </div>
        {accent && <span className="text-[12px] font-semibold tabular-nums text-ink">{accent}</span>}
      </div>
      <div className="mt-1.5 truncate text-[14px] font-semibold text-ink" title={value}>
        {value}
      </div>
      {children && <div className="mt-2">{children}</div>}
    </div>
  )
}

function LinkRow({
  icon: Icon,
  label,
  desc,
  href,
  soon
}: {
  icon: IconType
  label: string
  desc: string
  href: string
  soon: string
}): ReactNode {
  const enabled = href.length > 0
  const inner = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised/60 text-accent">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{label}</span>
        <span className="block truncate text-[11.5px] text-faint">{enabled ? desc : soon}</span>
      </span>
      {enabled ? (
        <ExternalLink className="size-4 shrink-0 text-faint" />
      ) : (
        <span className="chip shrink-0 border-line/20 text-faint">{soon}</span>
      )}
    </>
  )
  const cls = 'flex items-center gap-3 rounded-xl border border-line/[0.07] p-2.5 transition'
  return enabled ? (
    <a href={href} target="_blank" rel="noreferrer" className={cx(cls, 'hover:border-accent/30 hover:bg-white/[0.03]')}>
      {inner}
    </a>
  ) : (
    <div className={cx(cls, 'opacity-60')}>{inner}</div>
  )
}

export function AboutPage(): ReactNode {
  const { t, settings } = useApp()
  const fr = settings.lang === 'fr'
  const [info, setInfo] = useState<SysInfo | null>(null)
  const [ramHist, setRamHist] = useState<number[]>([])
  const [cpuHist, setCpuHist] = useState<number[]>([])

  useEffect(() => {
    let alive = true
    const push = (arr: number[], v: number): number[] => {
      const next = arr.length >= HISTORY ? arr.slice(arr.length - HISTORY + 1) : arr.slice()
      next.push(v)
      return next
    }
    const pull = (): void => {
      try {
        void window.system
          ?.info()
          .then((i) => {
            if (!alive) return
            setInfo(i)
            const ram = i.mem.total > 0 ? (i.mem.total - i.mem.free) / i.mem.total : 0
            setRamHist((h) => push(h, ram))
            setCpuHist((h) => push(h, i.cpuLoad))
          })
          .catch(() => {})
      } catch {
        /* preload not ready */
      }
    }
    pull()
    const id = window.setInterval(pull, 2000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  const ramUsed = info ? info.mem.total - info.mem.free : 0
  const ramPct = info && info.mem.total > 0 ? (ramUsed / info.mem.total) * 100 : 0
  const cpuPct = info ? info.cpuLoad * 100 : 0

  return (
    <div className="space-y-6">
      <PageHeader icon={<Info className="size-6" />} title={t('about.title')} subtitle={t('about.subtitle')} />

      {/* System */}
      <Card className="space-y-4">
        <SectionTitle title={t('about.system')} hint={t('about.system.hint')} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Stat
            icon={MemoryStick}
            label={t('about.ram')}
            value={info ? t('about.used', { used: fmtBytes(ramUsed, fr), total: fmtBytes(info.mem.total, fr) }) : '…'}
            accent={info ? `${Math.round(ramPct)}%` : undefined}
          >
            <Sparkline data={ramHist} tone={ramPct >= 85 ? 'danger' : ramPct >= 65 ? 'warn' : 'accent'} />
          </Stat>

          <Stat
            icon={Cpu}
            label={t('about.cpuLoad')}
            value={info ? info.cpu : '…'}
            accent={info ? `${Math.round(cpuPct)}%` : undefined}
          >
            <Sparkline data={cpuHist} tone={cpuPct >= 85 ? 'danger' : cpuPct >= 65 ? 'warn' : 'accent'} />
            {info && <span className="mt-1 block text-[11px] text-faint">{t('about.cores', { n: info.cpuCount })}</span>}
          </Stat>
        </div>

        {/* Drives */}
        <div>
          <div className="mb-2 flex items-center gap-2 text-faint">
            <HardDrive className="size-4" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">{t('about.drives')}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {info?.disks.length
              ? info.disks.map((d) => {
                  const used = d.total - d.free
                  const pct = d.total > 0 ? (used / d.total) * 100 : 0
                  return (
                    <div key={d.name} className="rounded-xl border border-line/[0.07] bg-raised/40 p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-ink">
                          {d.name}
                          {d.label ? <span className="ml-1.5 text-[11.5px] font-normal text-faint">{d.label}</span> : null}
                        </span>
                        <span className="shrink-0 text-[11px] font-semibold tabular-nums text-ink">{Math.round(pct)}%</span>
                      </div>
                      <div className="mt-2">
                        <Meter pct={pct} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-faint">
                        <span>{t('about.used', { used: fmtBytes(used, fr), total: fmtBytes(d.total, fr) })}</span>
                        <span>{t('about.freeOf', { free: fmtBytes(d.free, fr) })}</span>
                      </div>
                    </div>
                  )
                })
              : (
                  <p className="text-[12px] text-faint">{info ? t('about.diskNA') : '…'}</p>
                )}
          </div>
        </div>

        {/* OS + versions */}
        <div className="grid grid-cols-1 gap-3 border-t border-line/[0.07] pt-3 sm:grid-cols-2">
          <Stat icon={MonitorSmartphone} label={t('about.os')} value={info ? info.os : '…'}>
            {info && <span className="text-[11.5px] text-faint">{info.arch}</span>}
          </Stat>
          <Stat icon={Clock} label={t('about.uptime')} value={info ? fmtUptime(info.uptime) : '…'} />
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line/[0.07] pt-3 text-[11.5px] text-faint">
          <span className="font-semibold uppercase tracking-wide">{t('about.versions')}</span>
          {info && (
            <>
              <span>Darling v{info.app}</span>
              <span>Electron {info.electron}</span>
              <span>Chrome {info.chrome}</span>
              <span>Node {info.node}</span>
            </>
          )}
        </div>
      </Card>

      {/* Links */}
      <Card className="space-y-3">
        <SectionTitle title={t('about.links')} hint={t('about.links.hint')} />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <LinkRow icon={Globe} label={t('about.link.yandere')} desc={t('about.link.yandere.desc')} href={LINKS.yandere} soon={t('about.dons.soon')} />
          <LinkRow icon={Github} label={t('about.link.github')} desc={t('about.link.github.desc')} href={LINKS.github} soon={t('about.dons.soon')} />
          <LinkRow icon={Globe} label={t('about.link.valyrix')} desc={t('about.link.valyrix.desc')} href={LINKS.valyrix} soon={t('about.dons.soon')} />
          <LinkRow icon={MessageCircle} label={t('about.link.discord')} desc={t('about.link.discord.desc')} href={LINKS.discord} soon={t('about.dons.soon')} />
        </div>
      </Card>

      {/* Support */}
      <Card className="space-y-3">
        <SectionTitle title={t('about.dons')} hint={t('about.dons.hint')} />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <LinkRow icon={Coffee} label={t('about.dons.kofi')} desc="ko-fi.com" href={DONATE.kofi} soon={t('about.dons.soon')} />
          <LinkRow icon={Heart} label={t('about.dons.paypal')} desc="paypal.me" href={DONATE.paypal} soon={t('about.dons.soon')} />
          <LinkRow icon={Wallet} label={t('about.dons.crypto')} desc="BTC / ETH / …" href={DONATE.crypto} soon={t('about.dons.soon')} />
        </div>
        <p className="pt-1 text-[11.5px] text-faint">{t('about.madeBy')}</p>
      </Card>
    </div>
  )
}
