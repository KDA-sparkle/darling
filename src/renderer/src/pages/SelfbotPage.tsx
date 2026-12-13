import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, LogIn, LogOut, PlugZap, Plus, Search, Server, Settings2, Users, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Row, Toggle, EmptyState } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { MODULES, type ModuleId } from '@shared/modules'
import type { SbLink, SbState } from '@shared/selfbot'

const EMPTY: SbState = {
  accounts: [],
  activeAccountId: null,
  active: null,
  loggedIn: false,
  features: [],
  catalog: []
}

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

const NITRO: Record<number, string> = {
  0: 'sb.nitro.none',
  1: 'sb.nitro.classic',
  2: 'sb.nitro.full',
  3: 'sb.nitro.basic'
}

// id -> icon name, so each script row can show its module glyph.
const ICON: Record<string, string> = Object.fromEntries(MODULES.map((m) => [m.id, m.icon]))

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

export function SelfbotPage(): ReactNode {
  const { t, navigate } = useApp()
  const [state, setState] = useState<SbState>(EMPTY)
  const [query, setQuery] = useState('')

  useEffect(() => {
    void window.selfbot.getState().then(setState)
    return window.selfbot.onEvent(setState)
  }, [])

  const setEnabled = (id: string, on: boolean): void => {
    void window.selfbot.setEnabled(id, state.activeAccountId, on).then(setState)
  }
  const setActive = (accountId: string | null): void => {
    void window.selfbot.setActive(accountId).then(setState)
  }
  const login = (): void => void window.selfbot.login().then(setState)
  const logout = (): void => void window.selfbot.logout().then(setState)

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
  // Search also narrows the account strip (by label / username), while always
  // keeping the account you are currently managing visible.
  const accountsShown = useMemo(
    () =>
      state.accounts.filter(
        (acc) =>
          !q ||
          acc.id === state.activeAccountId ||
          acc.label.toLowerCase().includes(q) ||
          (acc.username ?? '').toLowerCase().includes(q)
      ),
    [state.accounts, q, state.activeAccountId]
  )

  const a = state.active
  const p = a?.profile ?? null
  const link: SbLink = a?.link ?? 'offline'
  const online = link === 'online'
  const activeScripts = state.features.filter((f) => f.enabled).length
  const hasAccounts = state.accounts.length > 0
  const activeLabel = (p && p.username) || a?.tag || a?.label || t('sb.noAccount')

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

      {!hasAccounts ? (
        <Card className="!p-0 overflow-hidden">
          <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
            <PlugZap className="size-7 text-faint" />
            <p className="text-[13px] text-muted">{t('sb.noAccounts')}</p>
            <button className="btn-primary" onClick={() => navigate('settings')}>
              <Plus className="size-4" /> {t('sb.addAccount')}
            </button>
          </div>
        </Card>
      ) : (
        <>
          {/* Account strip: pick which account to manage */}
          <Card className="space-y-3">
            <SectionTitle title={t('sb.accountsTitle')} hint={t('sb.accountsHint')} />
            <div className="flex flex-wrap gap-2">
              {accountsShown.map((acc) => {
                const activeOne = acc.id === state.activeAccountId
                return (
                  <button
                    key={acc.id}
                    onClick={() => setActive(acc.id)}
                    className={cx(
                      'flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition',
                      activeOne
                        ? 'border-accent/50 bg-accent/10 shadow-[0_0_0_1px_rgb(var(--accent)/0.25)]'
                        : 'border-line/10 bg-black/10 hover:border-accent/30 hover:bg-white/[0.04]'
                    )}
                  >
                    <span className={cx('size-2 shrink-0 rounded-full', activeOne ? DOT[link] : 'bg-zinc-600')} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-ink">{acc.label}</span>
                      {acc.username && <span className="block truncate text-[11px] text-faint">{acc.username}</span>}
                    </span>
                  </button>
                )
              })}
              <button
                onClick={() => navigate('settings')}
                className="flex items-center gap-1.5 rounded-xl border border-dashed border-line/20 px-3 py-2 text-[12px] text-faint transition hover:border-accent/40 hover:text-ink"
              >
                <Plus className="size-4" /> {t('sb.addAccount')}
              </button>
            </div>
          </Card>

          {/* Active account card: profile + login/logout */}
          <Card className="!p-0 overflow-hidden">
            <div className="flex flex-wrap items-center gap-4 p-4">
              <div className="relative shrink-0">
                {p && p.avatarUrl ? (
                  <img src={p.avatarUrl} alt="" className="size-16 rounded-full border-2 border-accent/30 object-cover" />
                ) : (
                  <div className="grid size-16 place-items-center rounded-full border-2 border-accent/30 bg-raised text-faint">
                    <PlugZap className="size-6" />
                  </div>
                )}
                <span className={cx('absolute bottom-0.5 right-0.5 size-4 rounded-full border-2 border-surface', DOT[link])} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-bold text-ink">{activeLabel}</div>
                <div className="truncate text-[12px] text-faint">
                  {a?.label}
                  {p && p.tag ? ` · ${p.tag}` : a?.tag ? ` · ${a.tag}` : ''}
                </div>
                {p && p.id && (
                  <div className="mt-1 truncate text-[11px] text-faint">
                    {t('sb.userId')}: <span className="text-muted">{p.id}</span>
                  </div>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1', LINK_STYLE[link])}>
                    {t(`sb.link.${link}`)}
                  </span>
                  {p && (
                    <span className="chip text-[11px]">
                      {t('sb.nitro')}: {t(NITRO[p.nitro] ?? 'sb.nitro.none')}
                    </span>
                  )}
                  {a && a.users.length > 0 && (
                    <span className="flex items-center gap-1 text-[11px] text-faint">
                      <Users className="size-3.5" />
                      {t('sb.usedBy', { n: a.users.length })}
                    </span>
                  )}
                </div>
              </div>

              {p && (
                <div className="flex gap-4">
                  <Ring value={p.guilds} label={t('sb.servers')} icon={<Server className="size-3" />} />
                  <Ring value={p.friends} label={t('sb.friends')} icon={<Users className="size-3" />} />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line/10 bg-black/15 px-4 py-3">
              <div className="flex-1" />
              {state.loggedIn || online ? (
                <button className="btn-quiet !py-1.5 text-[12px]" onClick={logout}>
                  <LogOut className="size-4" /> {t('sb.logout')}
                </button>
              ) : (
                <button className="btn-primary !py-1.5 text-[12px]" disabled={link === 'connecting'} onClick={login}>
                  <LogIn className="size-4" /> {link === 'connecting' ? t('sb.connecting') : t('sb.login')}
                </button>
              )}
            </div>
            {link === 'error' && a?.error && (
              <div className="border-t border-line/10 bg-rose-500/5 px-4 py-2 text-[11px] text-rose-300/80">{a.error}</div>
            )}
          </Card>

          {/* Search */}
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

          {/* Scripts for the active account: on/off + configure */}
          <Card>
            <SectionTitle title={t('sb.scriptsFor', { name: activeLabel })} hint={t('sb.features.active', { n: activeScripts })} />
            <p className="-mt-2 mb-1 text-[12px] text-faint">{t('sb.perAccountNote')}</p>
            {features.length === 0 ? (
              <EmptyState icon={<PlugZap className="size-6" />} text={q ? t('sb.search.empty') : t('sb.noFeature')} />
            ) : (
              <div className="space-y-1">
                {features.map((f) => {
                  // How many OTHER accounts this script also runs on (Phase 3).
                  const elsewhere = f.accounts.filter((a) => a.accountId !== state.activeAccountId).length
                  return (
                  <Row key={f.id} label={t(f.nameKey)} hint={f.link === 'error' && f.error ? f.error : t(`sb.link.${f.link}`)}>
                    <div className="flex items-center gap-2.5">
                      {elsewhere > 0 && (
                        <span className="chip text-[11px] text-accent/80" title={t('sb.runningElsewhere', { n: elsewhere })}>
                          +{elsewhere}
                        </span>
                      )}
                      {f.activity && f.activity.count > 0 && (
                        <span className="chip text-[11px] text-faint" title={t(f.activity.labelKey)}>
                          {f.activity.count} {t(f.activity.labelKey)}
                        </span>
                      )}
                      <span className={cx('size-2.5 shrink-0 rounded-full', DOT[f.link])} title={t(`sb.link.${f.link}`)} />
                      <button
                        className="btn-ghost inline-flex items-center gap-1.5 !px-2 !py-1 text-[11.5px]"
                        onClick={() => navigate(f.id as ModuleId)}
                        title={t('sb.configure')}
                      >
                        {ICON[f.id] ? <ModuleIcon name={ICON[f.id]} className="size-4" /> : <Settings2 className="size-4" />}
                        {t('sb.configure')}
                      </button>
                      <Toggle on={f.enabled} onChange={(v) => setEnabled(f.id, v)} label={t('sb.enable')} />
                    </div>
                  </Row>
                  )
                })}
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
        </>
      )}
    </div>
  )
}
