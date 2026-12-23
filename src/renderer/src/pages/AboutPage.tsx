import { useEffect, useState, type ReactNode, type ComponentType } from 'react'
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
  discord: '' // Discord invite, e.g. https://discord.gg/xxxxxxx
}
const DONATE = {
  kofi: '', // e.g. https://ko-fi.com/xxxxx
  paypal: '', // e.g. https://paypal.me/xxxxx
  crypto: '' // address or a page link
}
// -------------------------------------------------------------------------

type IconType = ComponentType<{ className?: string }>

function fmtBytes(n: number, fr: boolean): string {
  if (!Number.isFinite(n) || n <= 0) return fr ? '0 o' : '0 B'
  const units = fr ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const v = n / 1024 ** i
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

function fmtUptime(sec: number, fr: boolean): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${ss}s`
  return fr ? `${ss}s` : `${ss}s`
}

function Meter({ used, total }: { used: number; total: number }): ReactNode {
  const pct = total > 0 ? Math.min(100, Math.max(0, (used / total) * 100)) : 0
  const hot = pct >= 85
  const warm = pct >= 65
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised/70">
      <div
        className={cx(
          'h-full rounded-full transition-[width] duration-500',
          hot ? 'bg-danger' : warm ? 'bg-warn' : 'bg-accent'
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
  children
}: {
  icon: IconType
  label: string
  value: string
  children?: ReactNode
}): ReactNode {
  return (
    <div className="rounded-xl border border-line/[0.07] bg-raised/40 p-3.5">
      <div className="flex items-center gap-2 text-faint">
        <Icon className="size-4" />
        <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <div className="mt-2 truncate text-[15px] font-semibold text-ink" title={value}>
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

  useEffect(() => {
    let alive = true
    const pull = (): void => {
      try {
        void window.system
          ?.info()
          .then((i) => {
            if (alive) setInfo(i)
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
  const diskUsed = info?.disk ? info.disk.total - info.disk.free : 0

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
          >
            {info && <Meter used={ramUsed} total={info.mem.total} />}
          </Stat>

          <Stat
            icon={HardDrive}
            label={t('about.storage')}
            value={
              info?.disk
                ? t('about.used', { used: fmtBytes(diskUsed, fr), total: fmtBytes(info.disk.total, fr) })
                : info
                  ? t('about.diskNA')
                  : '…'
            }
          >
            {info?.disk && <Meter used={diskUsed} total={info.disk.total} />}
          </Stat>

          <Stat
            icon={Cpu}
            label={t('about.cpu')}
            value={info ? `${info.cpu}` : '…'}
          >
            {info && <span className="text-[11.5px] text-faint">{t('about.cores', { n: info.cpuCount })}</span>}
          </Stat>

          <Stat
            icon={MonitorSmartphone}
            label={t('about.os')}
            value={info ? `${info.os}` : '…'}
          >
            {info && <span className="text-[11.5px] text-faint">{info.arch}</span>}
          </Stat>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line/[0.07] pt-3 text-[11.5px] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" /> {t('about.uptime')} {info ? fmtUptime(info.uptime, fr) : '…'}
          </span>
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
