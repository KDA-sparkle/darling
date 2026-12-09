import { useEffect, useState, type ReactNode } from 'react'
import { Sparkles, X, Wrench, Rocket } from 'lucide-react'
import { useApp } from '../lib/store'
import { CHANGELOG, changesSince, cmpVersion, type ChangeEntry } from '@shared/changelog'

const LS_KEY = 'darling.lastSeenVersion'

/** Open the What's-new window manually (from Settings → Diagnostics). */
export function openWhatsNew(): void {
  window.dispatchEvent(new CustomEvent('darling:whatsnew'))
}

/**
 * Shows a "What's new" window automatically the first time the app runs on a
 * newer version than last seen, listing what each version since then brings.
 * Also opened on demand via openWhatsNew(). Mounted once in Shell.
 */
export function WhatsNew(): ReactNode {
  const { t, info, settings } = useApp()
  const [entries, setEntries] = useState<ChangeEntry[] | null>(null)

  // auto-show on version bump
  useEffect(() => {
    const seen = localStorage.getItem(LS_KEY)
    if (!seen) {
      // fresh install: don't spam the whole history, just remember this version
      localStorage.setItem(LS_KEY, info.version)
      return
    }
    if (cmpVersion(info.version, seen) > 0) {
      const since = changesSince(seen)
      if (since.length) setEntries(since)
      else localStorage.setItem(LS_KEY, info.version)
    }
  }, [info.version])

  // manual open
  useEffect(() => {
    const onOpen = (): void => setEntries(CHANGELOG)
    window.addEventListener('darling:whatsnew', onOpen)
    return () => window.removeEventListener('darling:whatsnew', onOpen)
  }, [])

  const close = (): void => {
    localStorage.setItem(LS_KEY, info.version)
    setEntries(null)
  }

  if (!entries) return null

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-4 backdrop-blur-sm"
      onMouseDown={close}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-line/20 bg-surface shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-line/10 px-5 py-4">
          <div className="grid size-9 place-items-center rounded-xl bg-accent/15 text-accent">
            <Sparkles className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">{t('whatsnew.title')}</div>
            <div className="text-[11.5px] text-faint">{t('whatsnew.subtitle', { v: info.version })}</div>
          </div>
          <button className="btn-ghost grid size-8 place-items-center !px-0" onClick={close} aria-label={t('whatsnew.close')}>
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {entries.map((e) => (
            <div key={e.version}>
              <div className="mb-2 flex items-baseline gap-2">
                <span className="text-[13px] font-semibold text-ink">v{e.version}</span>
                <span className="text-[11px] text-faint">{e.date}</span>
              </div>
              <ul className="space-y-1.5">
                {e.items.map((it, i) => (
                  <li key={i} className="flex gap-2.5 text-[12.5px] leading-relaxed text-muted">
                    <span
                      className={cmpTone(it.kind)}
                      title={it.kind === 'feat' ? t('whatsnew.feat') : t('whatsnew.fix')}
                    >
                      {it.kind === 'feat' ? <Rocket className="size-3.5" /> : <Wrench className="size-3.5" />}
                    </span>
                    <span>{settings.lang === 'en' ? it.en : it.fr}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-line/10 px-5 py-3 text-right">
          <button className="btn-primary" onClick={close}>
            {t('whatsnew.close')}
          </button>
        </div>
      </div>
    </div>
  )
}

function cmpTone(kind: 'feat' | 'fix'): string {
  return `mt-0.5 grid size-5 shrink-0 place-items-center rounded-md ${
    kind === 'feat' ? 'bg-accent/15 text-accent' : 'bg-white/5 text-faint'
  }`
}
