import { useState, type ComponentType, type ReactNode } from 'react'
import { Gauge, LayoutGrid, Settings as SettingsIcon, ShieldCheck, Sparkles, Stethoscope, UserRound } from 'lucide-react'
import { AppProvider, useApp, useT } from './lib/store'
import { cx } from './lib/format'
import { Toaster, ConfirmHost } from './components/ui/overlay'
import { Button, Spinner } from './components/ui/primitives'
import type { PageId } from './components/layout/Shell'
import { DashboardPage } from './pages/Dashboard'
import { ActivitiesPage } from './pages/Activities'
import { ActivityControlPage } from './pages/ActivityControl'
import { StudioPage } from './pages/studio/Studio'
import { ProfilesPage } from './pages/Profiles'
import { DiagnosticsPage } from './pages/Diagnostics'
import { SettingsPage } from './pages/Settings'

const NAV: { id: PageId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Gauge },
  { id: 'activities', label: 'Activities', icon: LayoutGrid },
  { id: 'control', label: 'Activity Control', icon: ShieldCheck },
  { id: 'studio', label: 'Activity Studio', icon: Sparkles },
  { id: 'profiles', label: 'Profiles', icon: UserRound },
  { id: 'diagnostics', label: 'Diagnostics', icon: Stethoscope },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
]

function Tabs({ page, onNavigate }: { page: PageId; onNavigate: (p: PageId) => void }) {
  const t = useT()
  return (
    <div className="mb-5 flex flex-wrap gap-1 border-b border-white/10 pb-2">
      {NAV.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => onNavigate(id)}
          aria-current={page === id ? 'page' : undefined}
          className={cx(
            'flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition',
            page === id ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-white/[0.04] hover:text-fg'
          )}
        >
          <Icon className="size-4" />
          {t(label)}
        </button>
      ))}
    </div>
  )
}

function Inner(): ReactNode {
  const { snapshot, loadError, reload } = useApp()
  const t = useT()
  const [page, setPage] = useState<PageId>('dashboard')

  if (loadError)
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
        <div className="text-lg font-semibold">{t("Couldn't load application data")}</div>
        <p className="text-[13px] text-muted">{loadError}</p>
        <Button onClick={reload}>{t('Retry')}</Button>
      </div>
    )
  if (!snapshot)
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner label={t('Loading local data…')} />
      </div>
    )

  const pages: Record<PageId, ReactNode> = {
    dashboard: <DashboardPage navigate={setPage} />,
    activities: <ActivitiesPage />,
    control: <ActivityControlPage navigate={setPage} />,
    studio: <StudioPage navigate={setPage} />,
    profiles: <ProfilesPage />,
    diagnostics: <DiagnosticsPage />,
    settings: <SettingsPage />
  }

  return (
    <div>
      <Tabs page={page} onNavigate={setPage} />
      <div key={page} className="animate-rise">
        {pages[page]}
      </div>
    </div>
  )
}

export function ActivityApp(): ReactNode {
  return (
    <AppProvider>
      <Inner />
      <Toaster />
      <ConfirmHost />
    </AppProvider>
  )
}
