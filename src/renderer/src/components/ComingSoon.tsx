import { useEffect, useState, type ReactNode } from 'react'
import { Hammer, Sparkles, X, Clock } from 'lucide-react'
import { useApp } from '../lib/store'
import { UPCOMING, roadmapSignature, type UpcomingItem } from '@shared/changelog'

const LS_KEY = 'darling.seenRoadmap'

/** Open the "Coming soon" teaser on demand (from Settings → Diagnostics). */
export function openRoadmap(): void {
  window.dispatchEvent(new CustomEvent('darling:roadmap'))
}

/**
 * A small, dismissible teaser pinned to the BOTTOM-RIGHT that previews what is
 * being worked on ('wip') or lined up next ('planned'), so people see what is
 * coming before it ships. It auto-pops once whenever the roadmap changes (a new
 * item, a reword, or a status flip), and can be reopened any time from Settings.
 * Mounted once in Shell.
 */
export function ComingSoon(): ReactNode {
  const { t, settings } = useApp()
  const [open, setOpen] = useState(false)

  // auto-show once per roadmap change (never on a truly empty roadmap)
  useEffect(() => {
    if (!UPCOMING.length) return
    const sig = roadmapSignature()
    if (localStorage.getItem(LS_KEY) !== sig) setOpen(true)
  }, [])

  // manual open
  useEffect(() => {
    const onOpen = (): void => setOpen(true)
    window.addEventListener('darling:roadmap', onOpen)
    return () => window.removeEventListener('darling:roadmap', onOpen)
  }, [])

  const close = (): void => {
    localStorage.setItem(LS_KEY, roadmapSignature())
    setOpen(false)
  }

  if (!open || !UPCOMING.length) return null

  const wip = UPCOMING.filter((u) => u.status === 'wip')
  const planned = UPCOMING.filter((u) => u.status === 'planned')
  const label = (u: UpcomingItem): string => (settings.lang === 'en' ? u.en : u.fr)

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex justify-end">
      <div
        className={`pointer-events-auto w-[330px] overflow-hidden rounded-2xl border border-white/10 bg-[var(--card)] shadow-2xl backdrop-blur${
          settings.reduceMotion ? '' : ' animate-rise'
        }`}
      >
        <div className="flex items-center gap-2.5 border-b border-line/10 px-4 py-3">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
            <Sparkles className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-ink">{t('soon.title')}</div>
            <div className="text-[11px] text-faint">{t('soon.subtitle')}</div>
          </div>
          <button
            className="btn-ghost -mr-1 grid size-7 shrink-0 place-items-center !px-0"
            onClick={close}
            aria-label={t('soon.close')}
            title={t('soon.close')}
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[46vh] space-y-3.5 overflow-y-auto px-4 py-3.5">
          {wip.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent/90">
                <Hammer className="size-3" /> {t('soon.wip')}
              </div>
              <ul className="space-y-1.5">
                {wip.map((u, i) => (
                  <li key={i} className="flex gap-2.5 text-[12px] leading-relaxed text-muted">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--accent)] animate-pulse" />
                    <span>{label(u)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {planned.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                <Clock className="size-3" /> {t('soon.planned')}
              </div>
              <ul className="space-y-1.5">
                {planned.map((u, i) => (
                  <li key={i} className="flex gap-2.5 text-[12px] leading-relaxed text-muted">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-white/25" />
                    <span>{label(u)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="border-t border-line/10 px-4 py-2.5 text-right">
          <button className="btn-quiet !py-1.5 text-[12px]" onClick={close}>
            {t('soon.gotit')}
          </button>
        </div>
      </div>
    </div>
  )
}
