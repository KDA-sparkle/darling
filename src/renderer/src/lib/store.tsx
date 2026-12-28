import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { translate } from '@shared/i18n'
import { applyThemeVars } from './theme'
import { useOwner } from './festive'
import { effectiveTheme } from '@shared/secret'
import type { Settings } from '@shared/settings'
import type { AppInfo, VaultEntryMeta } from '@shared/ipc'
import type { ModuleId } from '@shared/modules'

export type Route = 'dashboard' | 'settings' | 'docs' | 'about' | 'account' | ModuleId

type T = (key: string, vars?: Record<string, string | number>) => string

interface AppContextValue {
  info: AppInfo
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  vault: VaultEntryMeta[]
  refreshVault: () => Promise<void>
  route: Route
  /** The route navigated away from most recently (for breadcrumb/back). */
  prevRoute: Route | null
  navigate: (r: Route) => void
  t: T
  yandere: boolean
}

const AppContext = createContext<AppContextValue | null>(null)

function applyChrome(s: Settings): void {
  const el = document.documentElement
  el.dataset['theme'] = effectiveTheme(s.secretSkin, s.theme)
  el.dataset['accent'] = s.accent
  el.dataset['compact'] = String(s.compact)
  el.dataset['reduce'] = String(s.reduceMotion)
  el.lang = s.lang
}

export function AppProvider({
  info,
  initialSettings,
  initialVault,
  children
}: {
  info: AppInfo
  initialSettings: Settings
  initialVault: VaultEntryMeta[]
  children: ReactNode
}): ReactNode {
  const [settings, setSettings] = useState(initialSettings)
  const [vault, setVault] = useState(initialVault)
  const [route, setRoute] = useState<Route>('dashboard')
  const [prevRoute, setPrevRoute] = useState<Route | null>(null)
  // Ref mirror of the current route, so navigate() reads it without going stale
  // and without a setState-updater side effect (safe under StrictMode).
  const routeRef = useRef<Route>('dashboard')
  useEffect(() => {
    routeRef.current = route
  }, [route])
  const navigate = useCallback((r: Route) => {
    if (routeRef.current !== r) setPrevRoute(routeRef.current)
    setRoute(r)
  }, [])

  useEffect(() => applyChrome(settings), [settings])

  // A secret skin shown to the admin but never won goes away with the status.
  const owner = useOwner()
  useEffect(() => {
    const { secretSkin, secret500k, secretIcon } = settings
    const borrowed = (secretSkin === 's500k' && !secret500k) || (secretSkin === 's1b' && !secretIcon)
    if (owner === false && borrowed) void window.api.setSettings({ secretSkin: 'none' }).then(setSettings)
  }, [owner, settings])

  // Re-apply the active custom theme (Theme Workshop) at startup so it persists.
  useEffect(() => {
    window.themes
      ?.getState()
      .then((s) => {
        const active = s.themes.find((th) => th.id === s.activeId)
        if (active) applyThemeVars(active.vars)
      })
      .catch(() => {})
  }, [])

  // Language is owned globally by the suite: cascade it into the embedded
  // modules (activity = window.dam, tracker = window.dqm) so one toggle switches
  // the whole app. Fire-and-forget; modules persist it and re-render.
  useEffect(() => {
    const bridges = window as unknown as {
      dam?: { invoke(channel: string, input?: unknown): Promise<unknown> }
      dqm?: { invoke(channel: string, input?: unknown): Promise<unknown> }
    }
    void bridges.dam?.invoke('settings:update', { language: settings.lang }).catch(() => {})
    void bridges.dqm?.invoke('settings:update', { language: settings.lang }).catch(() => {})
  }, [settings.lang])

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = await window.api.setSettings(patch)
    setSettings(next)
  }, [])

  const refreshVault = useCallback(async () => {
    setVault(await window.api.vault.list())
  }, [])

  const theme = effectiveTheme(settings.secretSkin, settings.theme)
  const t = useCallback<T>(
    (key, vars) => translate(settings.lang, key, vars, theme === 'yandere'),
    [settings.lang, theme]
  )

  const value = useMemo<AppContextValue>(
    () => ({
      info,
      settings,
      updateSettings,
      vault,
      refreshVault,
      route,
      prevRoute,
      navigate,
      t,
      yandere: theme === 'yandere'
    }),
    [info, settings, updateSettings, vault, refreshVault, route, prevRoute, navigate, t, theme]
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
