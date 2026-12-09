import type { ReactNode } from 'react'
import { Home, Settings as SettingsIcon } from 'lucide-react'
import { cx } from '../lib/format'
import { useApp } from '../lib/store'
import { GROUP_LABEL, GROUP_ORDER, visibleModules, type ModuleMeta } from '@shared/modules'
import { ModuleIcon } from './ModuleIcon'
import { AffectionGauge } from './AffectionGauge'

function Item({
  active,
  collapsed,
  icon,
  label,
  token,
  onClick
}: {
  active: boolean
  collapsed: boolean
  icon: ReactNode
  label: string
  token?: boolean
  onClick: () => void
}): ReactNode {
  const { t } = useApp()
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cx(
        'group relative flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors',
        active ? 'bg-accent/[0.14] text-ink' : 'text-muted hover:bg-white/[0.04] hover:text-ink',
        collapsed && 'justify-center px-0'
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
        <span className="chip border-danger/30 bg-danger/10 text-danger" title={t('badge.token.title')}>
          {t('badge.token')}
        </span>
      )}
    </button>
  )
}

export function Sidebar({ collapsed }: { collapsed: boolean }): ReactNode {
  const { t, route, navigate, yandere, settings } = useApp()

  const shown = visibleModules(settings.hiddenModules, settings.moduleOrder)
  const groups = GROUP_ORDER.map((g) => ({
    group: g,
    items: shown.filter((m) => m.group === g)
  })).filter((g) => g.items.length > 0)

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

      <div className="mt-1 flex-1 space-y-3 overflow-y-auto">
        {groups.map(({ group, items }) => (
          <div key={group}>
            {!collapsed && (
              <div className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                {t(GROUP_LABEL[group])}
              </div>
            )}
            <div className="space-y-0.5">
              {items.map((m: ModuleMeta) => (
                <Item
                  key={m.id}
                  active={route === m.id}
                  collapsed={collapsed}
                  token={m.needsToken}
                  icon={<ModuleIcon name={m.icon} className="size-[18px]" />}
                  label={t(m.nameKey)}
                  onClick={() => navigate(m.id)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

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
