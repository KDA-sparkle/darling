import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, HeartCrack, Search, ShieldCheck, Sparkles, WifiOff, X, Zap, Radio } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx, normalize, byLabel } from '../lib/format'
import { GROUP_LABEL, GROUP_ORDER, MODULE_BY_ID, MODULES, visibleModules, type ModuleId, type ModuleMeta } from '@shared/modules'
import { ModuleIcon } from '../components/ModuleIcon'
import { GlitchText } from '../components/YandereFX'
import secretIconSrc from '../assets/secret.gif'
import secret500kSrc from '../assets/secret500k.jpg'

function HeroStat({ icon, value, label }: { icon: ReactNode; value: string; label: string }): ReactNode {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-9 place-items-center rounded-lg bg-white/[0.06] text-accent">{icon}</span>
      <div className="leading-tight">
        <div className="text-[18px] font-bold text-ink">{value}</div>
        <div className="text-[10.5px] uppercase tracking-[0.12em] text-faint">{label}</div>
      </div>
    </div>
  )
}

function Hero(): ReactNode {
  const { t, yandere, settings } = useApp()
  const ready = MODULES.filter((m) => m.status === 'ready').length
  const token = MODULES.filter((m) => m.needsToken).length
  const [online, setOnline] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    const pull = (): void => {
      try {
        void window.identity?.publicStats().then((s) => {
          if (alive && s) setOnline(s.online)
        })
      } catch {
        /* preload not ready */
      }
    }
    pull()
    const id = window.setInterval(pull, 30000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])
  // A rare easter-egg skin also re-dresses the home: its pfp and a secret
  // greeting, taking precedence over the normal/yandere welcome.
  const skin = settings.secretSkin
  const secret = skin !== 'none'
  const sfx = skin === 's1b' ? '.secret' : skin === 's500k' ? '.s500k' : ''
  const secretPfp = skin === 's500k' ? secret500kSrc : secretIconSrc
  return (
    <div className="panel hud relative overflow-hidden p-7 sm:p-9">
      {/* animated glow + grid + scanline behind the hero content */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 -top-24 size-72 animate-glowPulse rounded-full"
        style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.5), transparent 68%)' }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-grid [background-size:38px_38px] opacity-[0.5] [mask-image:radial-gradient(90%_120%_at_85%_0%,#000,transparent_72%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="h-16 w-full animate-scan bg-gradient-to-b from-transparent via-accent/[0.07] to-transparent" />
      </div>

      <div className="relative flex flex-col gap-6">
        <div className="flex items-start gap-4">
          <span className={cx('glyph-tile size-14 shrink-0 animate-float', secret && '!p-0 overflow-hidden')}>
            {secret ? (
              <img src={secretPfp} alt="" className="size-full rounded-[inherit] object-cover" />
            ) : yandere ? (
              <HeartCrack className="size-6" fill="currentColor" />
            ) : (
              <Sparkles className="size-6" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-accent">
              <Zap className="size-3" /> {secret ? t(`dash.tagline${sfx}`) : t('dash.tagline')}
            </div>
            <h1 className="neon-text text-[30px] font-black leading-tight">
              <GlitchText>{secret ? t(`dash.hello${sfx}`) : yandere ? t('dash.hello.yandere') : t('dash.hello')}</GlitchText>
            </h1>
            <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-muted">
              {secret ? t(`dash.intro${sfx}`) : t('dash.intro')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-10 gap-y-4 border-t border-line/10 pt-5">
          <HeroStat icon={<Sparkles className="size-4" />} value={String(MODULES.length)} label={t('dash.stat.total')} />
          <HeroStat icon={<ShieldCheck className="size-4" />} value={String(ready)} label={t('dash.stat.ready')} />
          <HeroStat icon={<Zap className="size-4" />} value={String(token)} label={t('dash.stat.token')} />
          <HeroStat icon={<WifiOff className="size-4" />} value={t('dash.stat.local.v')} label={t('dash.stat.local')} />
          {online !== null && (
            <HeroStat icon={<Radio className="size-4" />} value={String(online)} label={t('dash.stat.online')} />
          )}
          {yandere && settings.launchCount > 0 && (
            <span className="ml-auto text-[12px] italic text-accent/80">{t('dash.visit', { n: settings.launchCount })} ♡</span>
          )}
        </div>
      </div>
    </div>
  )
}

function ModuleCard({ m }: { m: ModuleMeta }): ReactNode {
  const { t, navigate } = useApp()
  const statusColor =
    m.status === 'ready' ? 'text-ok' : m.status === 'wip' ? 'text-warn' : 'text-faint'
  return (
    <button
      onClick={() => navigate(m.id)}
      className="panel hud group relative flex flex-col gap-3.5 overflow-hidden p-5 text-left transition duration-200 hover:-translate-y-1 hover:border-accent/40 hover:shadow-neon"
    >
      {/* accent wash that blooms on hover */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 size-28 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.28), transparent 70%)' }}
      />
      <div className="relative flex items-start gap-3">
        <span className="glyph-tile size-10 shrink-0 transition-transform duration-200 group-hover:scale-105">
          <ModuleIcon name={m.icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[14px] font-semibold text-ink">{t(m.nameKey)}</h3>
            {m.needsToken && (
              <span className="chip text-danger/90" title={t('badge.token.title')}>
                {t('badge.token')}
              </span>
            )}
          </div>
          <span className={cx('status mt-1.5', statusColor)}>{t(`status.${m.status}`)}</span>
        </div>
      </div>
      <p className="relative text-[12.5px] leading-relaxed text-muted">{t(m.descKey)}</p>
      <span className="relative mt-auto inline-flex items-center gap-1 text-[12px] font-medium text-accent opacity-60 transition group-hover:gap-2 group-hover:opacity-100">
        {t('dash.open')} <ArrowRight className="size-3.5" />
      </span>
    </button>
  )
}

export function Dashboard(): ReactNode {
  const { t, settings } = useApp()
  const [query, setQuery] = useState('')
  const shown = visibleModules(settings.hiddenModules, settings.moduleOrder)
  // Alphabetical within each section by default; a manual order wins.
  const alpha = settings.moduleOrder.length === 0
  const sortAlpha = (items: ModuleMeta[]): ModuleMeta[] =>
    alpha ? [...items].sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey))) : items
  const groups = GROUP_ORDER.map((g) => ({ group: g, items: sortAlpha(shown.filter((m) => m.group === g)) })).filter(
    (g) => g.items.length > 0
  )
  const shownIds = new Set(shown.map((m) => m.id))
  const favItems = (
    settings.pinnedModules
      .filter((id) => shownIds.has(id as ModuleId))
      .map((id) => MODULE_BY_ID[id as ModuleId])
      .filter(Boolean) as ModuleMeta[]
  ).sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey)))

  const q = normalize(query)
  const results = useMemo(() => {
    if (!q) return []
    return shown
      .filter((m) => normalize(t(m.nameKey)).includes(q) || normalize(t(m.descKey)).includes(q))
      .sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey)))
  }, [q, shown, t])

  const searchBar = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
      <input
        className="input !pl-10 !pr-9"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('dash.search')}
        aria-label={t('dash.search')}
      />
      {query && (
        <button
          className="btn-ghost absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center !px-0"
          onClick={() => setQuery('')}
          aria-label={t('dash.search.clear')}
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )

  if (q) {
    return (
      <div className="space-y-6">
        {searchBar}
        <section>
          <h2 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">
            <span className="h-px w-5 bg-gradient-to-r from-accent/70 to-transparent" />
            {t('dash.search.results', { n: results.length })}
          </h2>
          {results.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-faint">{t('dash.search.empty')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((m) => (
                <ModuleCard key={m.id} m={m} />
              ))}
            </div>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Hero />

      {searchBar}

      {favItems.length > 0 && (
        <section>
          <h2 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">
            <span className="h-px w-5 bg-gradient-to-r from-accent/70 to-transparent" />
            {t('group.favorites')}
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {favItems.map((m) => (
              <ModuleCard key={m.id} m={m} />
            ))}
          </div>
        </section>
      )}

      {groups.map(({ group, items }) => (
        <section key={group}>
          <h2 className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">
            <span className="h-px w-5 bg-gradient-to-r from-accent/70 to-transparent" />
            {t(GROUP_LABEL[group])}
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((m) => (
              <ModuleCard key={m.id} m={m} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
