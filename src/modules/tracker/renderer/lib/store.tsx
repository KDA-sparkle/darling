import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppMeta, InvokeChannel, InvokePayload, InvokeResult } from '@tracker-shared/ipc'
import { translate, type TKey, type TVars } from '@tracker-shared/i18n'
import type { AppState, LabState } from '@tracker-shared/schemas'
import { systemTimeZone } from '@tracker-shared/time'
import { Icon } from '../components/Icons'

function HeartLoader() {
  return (
    <div className="flex flex-col items-center gap-3">
      <Icon.Heart filled size={40} className="animate-heartbeat drop-shadow-[0_0_14px_rgb(var(--accent))]" />
      <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-faint">♡</span>
    </div>
  )
}

export type Page = 'dashboard' | 'quests' | 'planner' | 'rewards' | 'notifications' | 'lab' | 'settings' | 'diagnostics'
export const PAGES: Page[] = ['dashboard', 'quests', 'planner', 'rewards', 'notifications', 'lab', 'settings', 'diagnostics']

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  text: string
}

interface Ctx {
  state: AppState
  meta: AppMeta
  lab: LabState | null
  now: Date
  timeZone: string
  locale: string
  page: Page
  setPage: (p: Page) => void
  t: (key: TKey, vars?: TVars) => string
  call: <C extends InvokeChannel>(
    channel: C,
    ...payload: InvokePayload<C> extends undefined ? [] : [InvokePayload<C>]
  ) => Promise<InvokeResult[C] | null>
  toast: (kind: Toast['kind'], text: string) => void
  toasts: Toast[]
  dismissToast: (id: number) => void
  /** Ask the Quests page to open the editor (null = new quest). */
  editQuest: (id: string | null) => void
  editing: { id: string | null } | null
  closeEditor: () => void
  searchRef: React.MutableRefObject<HTMLInputElement | null>
}

const AppContext = createContext<Ctx | null>(null)

export function useApp(): Ctx {
  const c = useContext(AppContext)
  if (!c) throw new Error('useApp outside provider')
  return c
}

const APP_STATE_RESULTS = new Set<InvokeChannel>([
  'quest:save', 'quest:delete', 'quests:clear', 'session:save', 'session:delete', 'template:save',
  'template:delete', 'settings:update', 'settings:reset', 'reminder:snooze', 'reminder:handle'
])
const LAB_RESULTS = new Set<InvokeChannel>([
  'lab:get', 'lab:save-quest', 'lab:delete-quest', 'lab:set-clock', 'lab:advance', 'lab:progress-tick', 'lab:reset', 'lab:load-scenario'
])

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null)
  const [meta, setMeta] = useState<AppMeta | null>(null)
  const [lab, setLab] = useState<LabState | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [page, setPage] = useState<Page>('dashboard')
  const [toasts, setToasts] = useState<Toast[]>([])
  const [editing, setEditing] = useState<{ id: string | null } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const toastId = useRef(0)
  const searchRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    window.dqm
      .invoke('state:get')
      .then((r) => {
        setState(r.state)
        setMeta(r.meta)
      })
      .catch((e: Error) => setLoadError(e.message))
    const offs = [
      window.dqm.on('state:changed', setState),
      window.dqm.on('lab:changed', setLab),
      window.dqm.on('nav:goto', (p) => {
        if ((PAGES as string[]).includes(p)) setPage(p as Page)
      })
    ]
    const timer = setInterval(() => setNow(new Date()), 15_000)
    return () => {
      offs.forEach((off) => off())
      clearInterval(timer)
    }
  }, [])

  const lang = state?.settings.language ?? 'en'
  const t = useCallback((key: TKey, vars?: TVars) => translate(lang, key, vars), [lang])

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++toastId.current
    setToasts((ts) => [...ts.slice(-3), { id, kind, text }])
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const call = useCallback(
    async <C extends InvokeChannel>(channel: C, ...payload: InvokePayload<C> extends undefined ? [] : [InvokePayload<C>]) => {
      try {
        const res = await window.dqm.invoke(channel, ...payload)
        if (APP_STATE_RESULTS.has(channel)) setState(res as AppState)
        if (LAB_RESULTS.has(channel)) setLab(res as LabState)
        return res
      } catch (e) {
        toast('error', (e as Error).message)
        return null
      }
    },
    [toast]
  )

  // Appearance (theme / accent / compact / lang) is owned globally by the
  // Discord Suite shell, so this module no longer writes to <html>.

  const value = useMemo<Ctx | null>(() => {
    if (!state || !meta) return null
    return {
      state,
      meta,
      lab,
      now,
      timeZone: systemTimeZone(),
      locale: state.settings.language === 'fr' ? 'fr-FR' : 'en-US',
      page,
      setPage,
      t,
      call,
      toast,
      toasts,
      dismissToast: (id) => setToasts((ts) => ts.filter((x) => x.id !== id)),
      editQuest: (id) => setEditing({ id }),
      editing,
      closeEditor: () => setEditing(null),
      searchRef
    }
  }, [state, meta, lab, now, page, t, call, toast, toasts, editing])

  if (loadError) {
    return (
      <div className="grid h-full place-items-center p-10 text-center">
        <div className="panel max-w-md p-8">
          <p className="font-display text-lg font-semibold text-danger">Could not load local data</p>
          <p className="mt-2 text-muted">{loadError}</p>
        </div>
      </div>
    )
  }
  if (!value) {
    return (
      <div className="grid h-full place-items-center bg-bg text-accent">
        <HeartLoader />
      </div>
    )
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
