import type { ErrorInfo, ReactNode } from 'react'
import './styles.css'
import { Component, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProvider } from './lib/store'
import { YanLifeProvider } from './lib/yanlife'
import { Shell } from './components/Shell'
import type { AppInfo, VaultEntryMeta } from '@shared/ipc'
import type { Settings } from '@shared/settings'
import { appNotify } from './lib/appNotify'

// ---- global renderer error capture -----------------------------------------
// console.error is mirrored into the main log file via electron-log's
// spyRendererConsole, so these two handlers make silent renderer crashes land
// in %APPDATA%/Darling/logs/main.log instead of leaving it empty.
window.addEventListener('error', (e) => {
  console.error('[renderer:error]', e.message, e.error?.stack ?? '', `${e.filename}:${e.lineno}:${e.colno}`)
  appNotify({ level: 'error', title: 'Erreur', message: e.message, ttl: 10000 })
})
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason
  console.error('[renderer:unhandledrejection]', r?.stack ?? r?.message ?? String(r))
  // a vault failure already raises its own toast from the shell
  if (String(r?.message ?? r).includes('vault-')) return
  appNotify({ level: 'error', title: 'Erreur (promesse)', message: r?.message ?? String(r), ttl: 10000 })
})

// ---- React error boundary ---------------------------------------------------
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[renderer:react]', error.stack ?? error.message, info.componentStack ?? '')
  }
  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="max-w-md">
          <div className="mb-1 text-[15px] font-semibold text-danger">Une erreur est survenue</div>
          <p className="text-[12.5px] text-muted">
            L’interface a planté. Les détails ont été enregistrés dans le journal, ouvre-le et
            envoie-le pour qu’on corrige.
          </p>
          <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-black/30 p-3 text-left font-mono text-[11px] text-faint">
            {this.state.error.message}
          </pre>
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" onClick={() => window.updater.openLogs()}>
            Ouvrir les journaux
          </button>
          <button className="btn-quiet" onClick={() => window.location.reload()}>
            Recharger
          </button>
        </div>
      </div>
    )
  }
}

function Boot(): ReactNode {
  const [data, setData] = useState<{ info: AppInfo; settings: Settings; vault: VaultEntryMeta[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([window.api.getAppInfo(), window.api.getSettings(), window.api.vault.list()])
      .then(([info, settings, vault]) => setData({ info, settings, vault }))
      .catch((e) => setError(String(e?.message ?? e)))
  }, [])

  if (error)
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-danger">
        {error}
      </div>
    )
  if (!data)
    return (
      <div className="flex h-full items-center justify-center">
        <span className="size-7 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
      </div>
    )

  return (
    <AppProvider info={data.info} initialSettings={data.settings} initialVault={data.vault}>
      <YanLifeProvider>
        <Shell />
      </YanLifeProvider>
    </AppProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Boot />
    </ErrorBoundary>
  </StrictMode>
)
