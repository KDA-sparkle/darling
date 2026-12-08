import { useEffect } from 'react'
import { AppProvider, useApp, PAGES, type Page } from './lib/store'
import { cx, Toasts } from './components/ui'
import { QuestEditorHost } from './components/QuestEditor'
import { Dashboard } from './pages/Dashboard'
import { Quests } from './pages/Quests'
import { Planner } from './pages/Planner'
import { Rewards } from './pages/Rewards'
import { Notifications } from './pages/Notifications'
import { Lab } from './pages/Lab'
import { SettingsPage } from './pages/Settings'
import { Diagnostics } from './pages/Diagnostics'

const PAGE_COMPONENT: Record<Page, () => React.ReactNode> = {
  dashboard: Dashboard,
  quests: Quests,
  planner: Planner,
  rewards: Rewards,
  notifications: Notifications,
  lab: Lab,
  settings: SettingsPage,
  diagnostics: Diagnostics
}

function Tabs() {
  const { page, setPage, t } = useApp()
  return (
    <div className="mb-5 flex flex-wrap gap-1 border-b border-line/[0.07] pb-2">
      {PAGES.map((p, i) => (
        <button
          key={p}
          data-nav={p}
          onClick={() => setPage(p)}
          aria-current={page === p ? 'page' : undefined}
          className={cx(
            'rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition',
            page === p ? 'bg-accent/[0.14] text-ink' : 'text-muted hover:bg-line/[0.05] hover:text-ink',
            p === 'lab' && 'ml-1'
          )}
          title={`Ctrl+${i + 1}`}
        >
          {t(`nav.${p}`)}
          {p === 'lab' && <span className="ml-1 font-mono text-[9px] tracking-widest text-warn/80">SIM</span>}
        </button>
      ))}
    </div>
  )
}

function TrackerInner() {
  const { page, setPage, editQuest, editing } = useApp()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'n' && !editing) {
        e.preventDefault()
        editQuest(null)
      } else if (e.ctrlKey && /^[1-8]$/.test(e.key)) {
        e.preventDefault()
        setPage(PAGES[Number(e.key) - 1]!)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPage, editQuest, editing])

  const Page = PAGE_COMPONENT[page]
  return (
    <div data-app-ready="true">
      <Tabs />
      <div key={page} className="animate-rise">
        <Page />
      </div>
      <QuestEditorHost />
      <Toasts />
    </div>
  )
}

export function TrackerApp(): React.ReactNode {
  return (
    <AppProvider>
      <TrackerInner />
    </AppProvider>
  )
}
