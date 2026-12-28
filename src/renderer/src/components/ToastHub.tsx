import { useEffect, useState, type ReactNode } from 'react'
import { Info, CheckCircle2, AlertTriangle, XCircle, X } from 'lucide-react'
import { onAppNotify, type AppNotification, type AppNotifyLevel } from '../lib/appNotify'

const ICON: Record<AppNotifyLevel, ReactNode> = {
  info: <Info size={16} className="text-[var(--accent)]" />,
  ok: <CheckCircle2 size={16} className="text-ok" />,
  warn: <AlertTriangle size={16} className="text-warn" />,
  error: <XCircle size={16} className="text-danger" />
}

/**
 * Renders the app-wide notification bus as a stack of top-right toasts. Mounted
 * once in Shell. Sits just below the update banner (top-24) so the two never
 * overlap. Each toast auto-dismisses after its ttl unless ttl is 0.
 */
export function ToastHub(): ReactNode {
  const [toasts, setToasts] = useState<AppNotification[]>([])

  useEffect(() => {
    return onAppNotify((n) => {
      setToasts((list) => {
        const next = list.filter((t) => !n.group || t.group !== n.group)
        if (n.closed) return next
        next.push(n)
        // keep at most 5 on screen, the oldest of the lowest priority leaving first
        while (next.length > 5) {
          const low = Math.min(...next.map((t) => t.priority ?? 0))
          next.splice(next.findIndex((t) => (t.priority ?? 0) === low), 1)
        }
        return next
      })
      if (n.ttl && n.ttl > 0) {
        window.setTimeout(() => {
          setToasts((list) => list.filter((t) => t.id !== n.id))
        }, n.ttl)
      }
    })
  }, [])

  const dismiss = (n: AppNotification): void => {
    n.onClose?.()
    setToasts((list) => list.filter((t) => t.id !== n.id))
  }

  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-auto fixed right-4 top-24 z-[55] flex max-h-[calc(100vh-7rem)] w-[320px] flex-col gap-2 overflow-y-auto">
      {/* highest priority first, so it is never the one scrolled out of view */}
      {[...toasts]
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
        .map((t) => (
          <div
            key={t.id}
            className="shrink-0 animate-rise rounded-2xl border border-line/10 bg-surface p-3 shadow-2xl"
            role="status"
        >
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/5">
              {ICON[t.level]}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-ink">{t.title}</div>
              {t.message && (
                  <div className="mt-0.5 max-h-[min(40vh,20rem)] overflow-y-auto whitespace-pre-line break-words text-[11.5px] leading-snug text-muted">
                    {t.message}
                  </div>
                )}
            </div>
            <button
              className="btn-ghost -mr-1 -mt-1 grid h-6 w-6 shrink-0 place-items-center !px-0"
              onClick={() => dismiss(t)}
              aria-label="Fermer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
