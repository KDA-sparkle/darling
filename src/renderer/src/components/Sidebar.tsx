import { useState, type ReactNode } from 'react'
import { ChevronDown, Home, Settings as SettingsIcon, Star, BookOpen, PlugZap, Bot, Search, X, Info, UserRound } from 'lucide-react'
import { cx, normalize, byLabel } from '../lib/format'
import { useApp } from '../lib/store'
import {
  GROUP_LABEL,
  GROUP_ORDER,
  MODULE_BY_ID,
  visibleModules,
  type ModuleId,
  type ModuleMeta
} from '@shared/modules'
import { ModuleIcon } from './ModuleIcon'
import { AffectionGauge } from './AffectionGauge'

function Item({
  active,
  collapsed,
  icon,
  label,
  token,
  pinned,
  onTogglePin,
  onClick
}: {
  active: boolean
  collapsed: boolean
  icon: ReactNode
  label: string
  token?: boolean
  pinned?: boolean
  onTogglePin?: () => void
  onClick: () => void
}): ReactNode {
  const { t } = useApp()
  return (
    <div className="group relative">
      <button
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={cx(
          'relative flex h-9 w-full items-center gap-3 rounded-lg text-left text-[13px] font-medium transition-colors',
          active ? 'bg-accent/[0.14] text-ink' : 'text-muted hover:bg-white/[0.04] hover:text-ink',
          collapsed ? 'justify-center px-0' : onTogglePin ? 'pl-2.5 pr-9' : 'px-2.5'
        )}
      >
        {active && (
          <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-accent shadow-[0_0_10px_rgb(var(--accent))]" />
        )}
        <span className={cx('grid size-[18px] shrink-0 place-items-center', active ? 'text-accent' : 'text-faint group-hover:text-muted')}>
          {icon}
        </span>
        {!collapsed && <span className="flex-1 truncate">{label}</span>}
        {!collapsed && token && (
          <span className="chip shrink-0 border-danger/30 bg-danger/10 text-danger" title={t('badge.token.title')}>
            {t('badge.token')}
          </span>
        )}
      </button>
      {!collapsed && onTogglePin && (
        <button
          onClick={onTogglePin}
          title={pinned ? t('nav.unpin') : t('nav.pin')}
          aria-pressed={pinned}
          className={cx(
            'absolute right-1.5 top-1/2 -translate-y-1/2 grid size-6 place-items-center rounded-md transition',
            pinned
              ? 'text-accent opacity-100'
              : 'text-faint opacity-0 group-hover:opacity-100 hover:text-ink hover:bg-white/[0.06]'
          )}
        >
          <Star className={cx('size-3.5', pinned && 'fill-current')} />
        </button>
      )}
    </div>
  )
}

export function Sidebar({ collapsed }: { collapsed: boolean }): ReactNode {
  const { t, route, navigate, yandere, settings, updateSettings } = useApp()
  const [query, setQuery] = useState('')
  const q = normalize(query)

  // The Selfbot hub and the Bot hub are top-level destinations (like Home), not
  // module cards inside a group, so they are excluded from the grouped list below.
  const shown = visibleModules(settings.hiddenModules, settings.moduleOrder).filter(
    (m) => m.id !== 'selfbot' && m.id !== 'bothub'
  )
  const pinnedIds = settings.pinnedModules.filter((id) => shown.some((m) => m.id === id))
  const pinnedSet = new Set(pinnedIds)

  const togglePin = (id: ModuleId): void => {
    const next = pinnedSet.has(id)
      ? settings.pinnedModules.filter((x) => x !== id)
      : [...settings.pinnedModules, id]
    void updateSettings({ pinnedModules: next })
  }
  const toggleGroup = (key: string): void => {
    const next = settings.collapsedGroups.includes(key)
      ? settings.collapsedGroups.filter((x) => x !== key)
      : [...settings.collapsedGroups, key]
    void updateSettings({ collapsedGroups: next })
  }

  // Alphabetical within each section by default; a manual order set in the
  // Module Manager takes over and is honoured as-is.
  const alpha = settings.moduleOrder.length === 0
  const sortAlpha = (items: ModuleMeta[]): ModuleMeta[] =>
    alpha ? [...items].sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey))) : items

  const groups = GROUP_ORDER.map((g) => ({
    key: g as string,
    label: GROUP_LABEL[g],
    items: sortAlpha(shown.filter((m) => m.group === g))
  })).filter((g) => g.items.length > 0)

  // Favourites pseudo-group, alphabetical, shown first when non-empty.
  const favItems = (pinnedIds.map((id) => MODULE_BY_ID[id as ModuleId]).filter(Boolean) as ModuleMeta[]).sort(
    (a, b) => byLabel(t(a.nameKey), t(b.nameKey))
  )
  const sections =
    favItems.length > 0
      ? [{ key: 'favorites', label: 'group.favorites', items: favItems }, ...groups]
      : groups

  const renderItems = (items: ModuleMeta[]): ReactNode =>
    items.map((m) => (
      <Item
        key={m.id}
        active={route === m.id}
        collapsed={collapsed}
        token={m.needsToken}
        pinned={pinnedSet.has(m.id)}
        onTogglePin={() => togglePin(m.id)}
        icon={<ModuleIcon name={m.icon} className="size-[18px]" />}
        label={t(m.nameKey)}
        onClick={() => navigate(m.id)}
      />
    ))

  return (
    <nav
      aria-label="Main"
      className={cx(
        'flex shrink-0 flex-col gap-1 border-r border-line/10 bg-surface/40 py-3 transition-[width] duration-200',
        collapsed ? 'w-[60px] px-2' : 'w-[232px] px-3'
      )}
    >
      <Item
        active={route === 'dashboard'}
        collapsed={collapsed}
        icon={<Home className="size-[18px]" />}
        label={t('nav.dashboard')}
        onClick={() => navigate('dashboard')}
      />
      <Item
        active={route === 'selfbot'}
        collapsed={collapsed}
        icon={<PlugZap className="size-[18px]" />}
        label={t('mod.selfbot.name')}
        onClick={() => navigate('selfbot')}
      />
      <Item
        active={route === 'bothub'}
        collapsed={collapsed}
        icon={<Bot className="size-[18px]" />}
        label={t('mod.bothub.name')}
        onClick={() => navigate('bothub')}
      />

      {!collapsed && (
        <div className="relative my-2 shrink-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('nav.filter')}
            spellCheck={false}
            className="h-8 w-full rounded-lg border border-line/[0.08] bg-white/[0.03] pl-8 pr-7 text-[12px] text-ink placeholder:text-faint outline-none transition focus:border-accent/40 focus:bg-white/[0.05]"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded text-faint transition hover:text-ink hover:bg-white/[0.06]"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}

      {collapsed && <div className="my-1.5 mx-2 h-px shrink-0 bg-line/[0.07]" />}

      <div className="flex-1 space-y-2 overflow-y-auto">
        {q ? (
          (() => {
            const hits = shown
              .filter((m) => normalize(t(m.nameKey)).includes(q))
              .sort((a, b) => byLabel(t(a.nameKey), t(b.nameKey)))
            return hits.length > 0 ? (
              <div className="space-y-0.5">{renderItems(hits)}</div>
            ) : (
              <p className="px-2.5 pt-2 text-[12px] text-faint">{t('nav.filter.empty')}</p>
            )
          })()
        ) : (
          sections.map(({ key, label, items }) => {
            const isCollapsed = !collapsed && settings.collapsedGroups.includes(key)
            return (
              <div key={key}>
                {!collapsed && (
                  <button
                    onClick={() => toggleGroup(key)}
                    className="flex w-full items-center gap-1.5 px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint transition-colors hover:text-muted"
                  >
                    <ChevronDown className={cx('size-3 transition-transform', isCollapsed && '-rotate-90')} />
                    <span className="shrink-0 text-left">{t(label)}</span>
                    <span className="h-px flex-1 bg-line/[0.07]" />
                    <span className="text-[9px] tabular-nums opacity-60">{items.length}</span>
                  </button>
                )}
                {!isCollapsed && <div className="space-y-0.5">{renderItems(items)}</div>}
              </div>
            )
          })
        )}
      </div>

      <div className={cx('my-1.5 h-px shrink-0 bg-line/[0.07]', collapsed ? 'mx-2' : 'mx-1')} />

      <Item
        active={route === 'docs'}
        collapsed={collapsed}
        icon={<BookOpen className="size-[18px]" />}
        label={t('nav.docs')}
        onClick={() => navigate('docs')}
      />

      <Item
        active={route === 'account'}
        collapsed={collapsed}
        icon={<UserRound className="size-[18px]" />}
        label={t('nav.account')}
        onClick={() => navigate('account')}
      />

      <Item
        active={route === 'about'}
        collapsed={collapsed}
        icon={<Info className="size-[18px]" />}
        label={t('nav.about')}
        onClick={() => navigate('about')}
      />

      <Item
        active={route === 'settings'}
        collapsed={collapsed}
        icon={<SettingsIcon className="size-[18px]" />}
        label={t('nav.settings')}
        onClick={() => navigate('settings')}
      />

      {!collapsed && <AffectionGauge />}

      {!collapsed && (
        <p className="px-2.5 pt-1 text-[10.5px] leading-relaxed text-faint">
          {yandere ? t('app.tagline.yandere') : t('app.tagline')}
          {yandere && settings.launchCount > 0 && (
            <span className="mt-1 block text-accent"> {t('dash.visit', { n: settings.launchCount })} ♡</span>
          )}
        </p>
      )}
    </nav>
  )
}
