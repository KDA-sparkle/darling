import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { useEffect } from 'react'
import { ArrowRight, PlugZap, Search, Server, Users, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Row, Toggle, EmptyState } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import type { ModuleId } from '@shared/modules'
import type { SbLink, SbState } from '@shared/selfbot'

const EMPTY: SbState = { accounts: [], connections: [], features: [], catalog: [] }

const LINK_STYLE: Record<SbLink, string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const DOT: Record<SbLink, string> = {
  offline: 'bg-zinc-500',
  connecting: 'bg-amber-400 animate-pulse',
  online: 'bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/60',
  error: 'bg-rose-400'
}

function StatTile({ value, label }: { value: number | string; label: string }): ReactNode {
  return (
    <div className="flex-1 rounded-xl border border-line/10 bg-black/15 px-4 py-3 text-center">
      <div className="text-[22px] font-bold leading-none text-ink">{value}</div>
      <div className="mt-1.5 text-[10px] uppercase tracking-[0.12em] text-faint">{label}</div>
    </div>
  )
}

/** A circular counter in the spirit of the profile rings. */
function Ring({ value, label, icon }: { value: number; label: string; icon: ReactNode }): ReactNode {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="grid size-16 place-items-center rounded-full border-2 border-accent/30 bg-accent/5 shadow-[inset_0_0_14px_-6px_rgb(var(--accent))]">
        <div className="text-[17px] font-bold leading-none text-ink">{value}</div>
      </div>
      <span className="flex items-center gap-1 text-[10px] uppercase tracking-[0.1em] text-faint">
        {icon}
        {label}
      </span>
    </div>
  )
}

const NITRO: Record<number, string> = {
  0: 'sb.nitro.none',
  1: 'sb.nitro.classic',
  2: 'sb.nitro.full',
  3: 'sb.nitro.basic'
}

export function SelfbotPage(): ReactNode {
  const { t, navigate } = useApp()
  const [state, setState] = useState<SbState>(EMPTY)
  const [query, setQuery] = useState('')

  useEffect(() => {
    void window.selfbot.getState().then(setState)
    return window.selfbot.onEvent(setState)
  }, [])

  const setEnabled = (id: string, on: boolean): void => {
    void window.selfbot.setEnabled(id, on).then(setState)
  }
  const setAccount = (id: string, accountId: string | null): void => {
    void window.selfbot.setAccount(id, accountId).then(setState)
  }

  const accountLabel = (id: string | null): string => {
    if (!id) return t('sb.noAccount')
    const a = state.accounts.find((x) => x.id === id)
    return a ? a.label : id
  }

  const q = query.trim().toLowerCase()
  const features = useMemo(
    () => state.features.filter((f) => !q || t(f.nameKey).toLowerCase().includes(q)),
    [state.features, q, t]
  )
  const catalog = useMemo(
    () =>
      state.catalog.filter(
        (c) => !q || t(c.nameKey).toLowerCase().includes(q) || t(c.descKey).toLowerCase().includes(q)
      ),
    [state.catalog, q, t]
  )

  const online = state.connections.filter((c) => c.link === 'online').length
  const activeScripts = state.features.filter((f) => f.enabled).length

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <PlugZap className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.selfbot.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sb.subtitle')}</p>
        </div>
      </header>

      {/* At-a-glance tiles (connections / active scripts / accounts). */}
      <div className="flex gap-3">
        <StatTile value={online} label={t('sb.stat.connections')} />
        <StatTile value={activeScripts} label={t('sb.stat.active')} />
        <StatTile value={state.accounts.length} label={t('sb.stat.accounts')} />
      </div>

      {/* Search across every script. */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <input
          className="input !pl-10 !pr-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('sb.search')}
          aria-label={t('sb.search')}
        />
        {query && (
          <button
            className="btn-ghost absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center !px-0"
            onClick={() => setQuery('')}
            aria-label={t('sb.search.clear')}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Live shared connections */}
      <Card>
        <SectionTitle title={t('sb.connections')} hint={t('sb.connections.hint')} />
        {state.connections.length === 0 ? (
          <EmptyState icon={<PlugZap className="size-6" />} text={t('sb.noConnection')} />
        ) : (
          <div className="space-y-3">
            {state.connections.map((c) => {
              const p = c.profile
              return (
                <div
                  key={c.accountId}
                  className="overflow-hidden rounded-2xl border border-line/10 bg-black/15"
                >
                  <div className="flex flex-wrap items-center gap-4 p-4">
                    {/* avatar + presence dot */}
                    <div className="relative shrink-0">
                      {p && p.avatarUrl ? (
                        <img
                          src={p.avatarUrl}
                          alt=""
                          className="size-16 rounded-full border-2 border-accent/30 object-cover"
                        />
                      ) : (
                        <div className="grid size-16 place-items-center rounded-full border-2 border-accent/30 bg-raised text-faint">
                          <PlugZap className="size-6" />
                        </div>
                      )}
                      <span
                        className={cx(
                          'absolute bottom-0.5 right-0.5 size-4 rounded-full border-2 border-surface',
                          DOT[c.link]
                        )}
                      />
                    </div>

                    {/* identity */}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px] font-bold text-ink">
                        {(p && p.username) || c.tag || c.label}
                      </div>
                      <div className="truncate text-[12px] text-faint">
                        {c.label}
                        {p && p.tag ? ` · ${p.tag}` : c.tag ? ` · ${c.tag}` : ''}
                      </div>
                      {p && p.id && (
                        <div className="mt-1 truncate text-[11px] text-faint">
                          {t('sb.userId')}: <span className="text-muted">{p.id}</span>
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1', LINK_STYLE[c.link])}>
                          {t(`sb.link.${c.link}`)}
                        </span>
                        {p && (
                          <span className="chip text-[11px]">
                            {t('sb.nitro')}: {t(NITRO[p.nitro] ?? 'sb.nitro.none')}
                          </span>
                        )}
                        <span className="flex items-center gap-1 text-[11px] text-faint" title={c.users.join(', ')}>
                          <Users className="size-3.5" />
                          {t('sb.usedBy', { n: c.users.length })}
                        </span>
                      </div>
                    </div>

                    {/* rings */}
                    {p && (
                      <div className="flex gap-4">
                        <Ring value={p.guilds} label={t('sb.servers')} icon={<Server className="size-3" />} />
                        <Ring value={p.friends} label={t('sb.friends')} icon={<Users className="size-3" />} />
                      </div>
                    )}
                  </div>

                  {c.link === 'error' && c.error && (
                    <div className="border-t border-line/10 bg-rose-500/5 px-4 py-2 text-[11px] text-rose-300/80">
                      {c.error}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {/* Scripts wired into the hub (on/off) */}
      <Card>
        <SectionTitle title={t('sb.features')} hint={t('sb.features.hint')} />
        {features.length === 0 ? (
          <EmptyState icon={<PlugZap className="size-6" />} text={q ? t('sb.search.empty') : t('sb.noFeature')} />
        ) : (
          <div className="space-y-1">
            {features.map((f) => (
              <Row
                key={f.id}
                label={t(f.nameKey)}
                hint={f.link === 'error' && f.error ? f.error : accountLabel(f.accountId)}
              >
                <div className="flex items-center gap-2.5">
                  <span className={cx('size-2.5 shrink-0 rounded-full', DOT[f.link])} title={t(`sb.link.${f.link}`)} />
                  <select
                    className="input !h-8 !py-0 text-[12px]"
                    value={f.accountId ?? ''}
                    onChange={(e) => setAccount(f.id, e.target.value || null)}
                  >
                    <option value="">{t('sb.noAccount')}</option>
                    {state.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                        {a.username ? ` (${a.username})` : ''}
                      </option>
                    ))}
                  </select>
                  <Toggle on={f.enabled} onChange={(v) => setEnabled(f.id, v)} label={t('sb.enable')} />
                </div>
              </Row>
            ))}
          </div>
        )}
      </Card>

      {/* Every other token script, with a shortcut to its own page */}
      <Card>
        <SectionTitle title={t('sb.catalog')} hint={t('sb.catalog.hint')} />
        {catalog.length === 0 ? (
          <EmptyState icon={<PlugZap className="size-6" />} text={q ? t('sb.search.empty') : t('sb.catalog.empty')} />
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {catalog.map((c) => (
              <button
                key={c.id}
                onClick={() => navigate(c.id as ModuleId)}
                className="group flex items-center gap-3 rounded-xl border border-line/10 bg-black/10 px-3.5 py-2.5 text-left transition hover:border-accent/40 hover:bg-white/[0.04]"
              >
                <span className="glyph-tile size-9 shrink-0">
                  <ModuleIcon name={c.icon} className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t(c.nameKey)}</span>
                <ArrowRight className="size-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-accent" />
              </button>
            ))}
          </div>
        )}
      </Card>

      <p className="px-1 text-[11.5px] leading-relaxed text-faint">{t('sb.note')}</p>
    </div>
  )
}
