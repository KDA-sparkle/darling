import { useEffect, useState, type ReactNode } from 'react'
import { Download, RefreshCw, AlertTriangle, X } from 'lucide-react'
import { useApp } from '../lib/store'
import type { UpState } from '@shared/updater'

/**
 * A slim banner pinned to the bottom of the window that reflects the
 * auto-updater state. It only ever shows for states worth interrupting the
 * user over: an update is downloading, a downloaded update is ready to install,
 * or the updater errored. In dev / idle / up-to-date it renders nothing.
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
      // a fresh event (new status) is worth surfacing again
      setDismissed(false)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!state || dismissed) return null
  const { status } = state
  if (status !== 'downloading' && status !== 'downloaded' && status !== 'error') return null

  const isError = status === 'error'
  const ready = status === 'downloaded'

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-4">
      <div
        className="pointer-events-auto flex w-full max-w-[720px] items-center gap-3 rounded-2xl border border-white/10 bg-[var(--card)] px-4 py-3 shadow-2xl backdrop-blur"
        role="status"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5">
          {isError ? (
            <AlertTriangle size={18} className="text-rose-400" />
          ) : ready ? (
            <RefreshCw size={18} className="text-[var(--accent)]" />
          ) : (
            <Download size={18} className="text-[var(--accent)] animate-pulse" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          {isError ? (
            <>
              <div className="text-sm font-medium">{t('up.error')}</div>
              {state.error && (
                <div className="truncate text-xs opacity-60" title={state.error}>
                  {state.error}
                </div>
              )}
            </>
          ) : ready ? (
            <>
              <div className="text-sm font-medium">{t('up.downloaded')}</div>
              <div className="text-xs opacity-60">
                {t('up.restartHint', { v: state.newVersion ?? '' })}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-medium">{t('up.downloading')}</div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${state.progress ?? 0}%` }}
                />
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {ready && (
            <button className="btn-primary" onClick={() => window.updater.install()}>
              {t('up.restart')}
            </button>
          )}
          {isError && (
            <button className="btn-quiet" onClick={() => window.updater.openLogs()}>
              {t('up.openLogs')}
            </button>
          )}
          <button
            className="btn-ghost grid h-8 w-8 place-items-center !px-0"
            onClick={() => setDismissed(true)}
            aria-label={t('up.later')}
            title={t('up.later')}
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}
