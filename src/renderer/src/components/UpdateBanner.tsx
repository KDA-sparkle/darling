import { useEffect, useState, type ReactNode } from 'react'
import { Download, RefreshCw, AlertTriangle, X, Sparkles } from 'lucide-react'
import { useApp } from '../lib/store'
import type { UpState } from '@shared/updater'

/**
 * A small toast pinned to the TOP-RIGHT of the window that proposes an update
 * live — even while the app is open and in use. It appears as soon as a new
 * version is found (available), tracks the background download, and flips to a
 * "restart to install" prompt when ready. Dismissible; reappears on a new event.
 */
export function UpdateBanner(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UpState | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    let alive = true
    window.updater.getState().then((s) => {
      if (alive) setState(s)
    })
    const off = window.updater.onEvent((s) => {
      setState(s)
      setDismissed(false) // a fresh event is worth surfacing again
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!state || dismissed) return null
  const { status } = state
  const shown = status === 'available' || status === 'downloading' || status === 'downloaded' || status === 'error'
  if (!shown) return null

  const isError = status === 'error'
  const ready = status === 'downloaded'
  const inProgress = status === 'available' || status === 'downloading'

  const icon = isError ? (
    <AlertTriangle size={16} className="text-rose-400" />
  ) : ready ? (
    <RefreshCw size={16} className="text-[var(--accent)]" />
  ) : status === 'available' ? (
    <Sparkles size={16} className="text-[var(--accent)]" />
  ) : (
    <Download size={16} className="text-[var(--accent)] animate-pulse" />
  )

  return (
    <div className="pointer-events-none fixed right-4 top-14 z-[60] flex justify-end">
      <div className="pointer-events-auto w-[320px] animate-rise rounded-2xl border border-white/10 bg-[var(--card)] p-3 shadow-2xl backdrop-blur">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5">
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            {isError ? (
              <>
                <div className="text-[13px] font-semibold">{t('up.error')}</div>
                {state.error && (
                  <div className="mt-0.5 truncate text-[11px] opacity-60" title={state.error}>
                    {state.error}
                  </div>
                )}
              </>
            ) : ready ? (
              <>
                <div className="text-[13px] font-semibold">{t('up.downloaded')}</div>
                <div className="mt-0.5 text-[11.5px] opacity-70">
                  {t('up.restartHint', { v: state.newVersion ?? '' })}
                </div>
              </>
            ) : status === 'available' ? (
              <>
                <div className="text-[13px] font-semibold">{t('up.available')}</div>
                <div className="mt-0.5 text-[11.5px] opacity-70">
                  {state.newVersion ? `v${state.newVersion}` : ''} · {t('up.downloading')}
                </div>
              </>
            ) : (
              <>
                <div className="text-[13px] font-semibold">{t('up.downloading')}</div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${state.progress ?? 0}%` }}
                  />
                </div>
              </>
            )}
          </div>
          <button
            className="btn-ghost -mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center !px-0"
            onClick={() => setDismissed(true)}
            aria-label={t('up.later')}
            title={t('up.later')}
          >
            <X size={15} />
          </button>
        </div>

        {(ready || isError) && (
          <div className="mt-2.5 flex items-center justify-end gap-2">
            {isError && (
              <button className="btn-quiet !py-1.5 text-[12px]" onClick={() => window.updater.openLogs()}>
                {t('up.openLogs')}
              </button>
            )}
            {ready && (
              <button className="btn-primary !py-1.5 text-[12px]" onClick={() => window.updater.install()}>
                {t('up.restart')}
              </button>
            )}
          </div>
        )}
        {inProgress && status === 'downloading' && (
          <div className="mt-1 text-right text-[11px] opacity-50">{state.progress ?? 0}%</div>
        )}
      </div>
    </div>
  )
}
