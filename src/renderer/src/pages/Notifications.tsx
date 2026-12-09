import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bell, BellRing, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { MODULE_BY_ID, type ModuleId } from '@shared/modules'

// A log line any tapped module exposes, after normalisation.
interface FeedItem {
  module: ModuleId
  level: string
  text: string
  at: number
}
interface RawLog {
  level?: string
  text?: string
  at?: number
}
interface WithLogs {
  logs?: RawLog[]
}

// Modules whose state carries a `logs` array. Four stream via onEvent; autobump
// has no event channel so it is polled.
const STREAM_TAPS: { id: ModuleId; api: () => { getState: () => Promise<WithLogs>; onEvent: (cb: (s: WithLogs) => void) => () => void } }[] = [
  { id: 'greeter', api: () => window.greeter as never },
  { id: 'tickets', api: () => window.tickets as never },
  { id: 'twitch', api: () => window.twitch as never },
  { id: 'badges', api: () => window.badges as never }
]
const POLL_TAPS: { id: ModuleId; api: () => { getState: () => Promise<WithLogs> } }[] = [
  { id: 'autobump', api: () => window.autobump as never }
]

const LEVEL_DOT: Record<string, string> = {
  error: 'bg-danger',
  warn: 'bg-warn',
  ok: 'bg-ok',
  love: 'bg-accent'
}
const SETTINGS_KEY = 'darling.notifications.v1'
const SEEN_KEY = 'darling.notifications.seen'

interface NtSettings {
  desktop: boolean
  muted: ModuleId[]
  errorsOnlyDesktop: boolean
}
const loadSettings = (): NtSettings => {
  try {
    return { desktop: false, muted: [], errorsOnlyDesktop: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }
  } catch {
    return { desktop: false, muted: [], errorsOnlyDesktop: true }
  }
}

export function Notifications(): ReactNode {
  const { t } = useApp()
  const [byModule, setByModule] = useState<Record<string, FeedItem[]>>({})
  const [settings, setSettings] = useState<NtSettings>(loadSettings)
  const [seenAt, setSeenAt] = useState<number>(() => Number(localStorage.getItem(SEEN_KEY) || 0))
  const notifiedRef = useRef<Set<string>>(new Set())
  const mountedAt = useRef<number>(Date.now())

  // persist settings
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  }, [settings])

  const absorb = (id: ModuleId, s: WithLogs): void => {
    const items: FeedItem[] = (s.logs ?? [])
      .filter((l) => l && typeof l.at === 'number')
      .map((l) => ({ module: id, level: l.level ?? 'info', text: l.text ?? '', at: l.at as number }))
    setByModule((prev) => ({ ...prev, [id]: items }))
  }

  // The Quest Tracker exposes its own IPC bridge (window.dqm) with a different
  // shape: tap its recent fired reminders so quest deadlines reach this feed too.
  const absorbTracker = (st: { recentReminders?: { title?: string; body?: string; firedAt?: string }[] }): void => {
    const items: FeedItem[] = (st.recentReminders ?? [])
      .filter((r) => r && r.firedAt)
      .map((r) => ({
        module: 'tracker' as ModuleId,
        level: 'love',
        text: [r.title, r.body].filter(Boolean).join(' — '),
        at: Date.parse(r.firedAt as string)
      }))
      .filter((f) => !Number.isNaN(f.at))
    setByModule((prev) => ({ ...prev, tracker: items }))
  }

  useEffect(() => {
    const offs: (() => void)[] = []
    for (const tap of STREAM_TAPS) {
      try {
        const api = tap.api()
        void api.getState().then((s) => absorb(tap.id, s)).catch(() => {})
        offs.push(api.onEvent((s) => absorb(tap.id, s)))
      } catch {
        /* module bridge missing */
      }
    }
    const poll = (): void => {
      for (const tap of POLL_TAPS) {
        try {
          void tap.api().getState().then((s) => absorb(tap.id, s)).catch(() => {})
        } catch {
          /* ignore */
        }
      }
    }
    poll()
    const timer = setInterval(poll, 4000)
    // Quest Tracker tap (separate bridge + state shape).
    try {
      const dqm = window.dqm
      if (dqm) {
        void dqm.invoke('state:get').then((st) => absorbTracker(st as never)).catch(() => {})
        offs.push(dqm.on('state:changed', (st) => absorbTracker(st as never)))
      }
    } catch {
      /* tracker bridge missing */
    }
    return () => {
      for (const off of offs) off()
      clearInterval(timer)
    }
  }, [])

  const feed = useMemo<FeedItem[]>(() => {
    const all = Object.values(byModule).flat()
    all.sort((a, b) => b.at - a.at)
    return all.slice(0, 500)
  }, [byModule])

  const visible = feed.filter((f) => !settings.muted.includes(f.module))
  const unread = visible.filter((f) => f.at > seenAt).length

  // desktop notifications for fresh important lines
  useEffect(() => {
    if (!settings.desktop) return
    if (typeof Notification === 'undefined') return
    for (const f of visible) {
      if (f.at <= mountedAt.current) continue
      const key = `${f.module}:${f.at}:${f.text}`
      if (notifiedRef.current.has(key)) continue
      const important = f.level === 'error' || f.level === 'warn'
      if (settings.errorsOnlyDesktop && !important) continue
      notifiedRef.current.add(key)
      try {
        if (Notification.permission === 'granted') {
          new Notification(`Darling · ${t(MODULE_BY_ID[f.module]?.nameKey ?? f.module)}`, { body: f.text })
        }
      } catch {
        /* notifications unavailable */
      }
    }
  }, [visible, settings.desktop, settings.errorsOnlyDesktop, t])

  const markSeen = (): void => {
    const now = Date.now()
    setSeenAt(now)
    localStorage.setItem(SEEN_KEY, String(now))
  }
  const toggleMute = (id: ModuleId): void =>
    setSettings((s) => ({
      ...s,
      muted: s.muted.includes(id) ? s.muted.filter((m) => m !== id) : [...s.muted, id]
    }))
  const enableDesktop = async (v: boolean): Promise<void> => {
    if (v && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      try {
        await Notification.requestPermission()
      } catch {
        /* ignore */
      }
    }
    setSettings((s) => ({ ...s, desktop: v }))
  }

  const tappable: ModuleId[] = [...STREAM_TAPS, ...POLL_TAPS].map((x) => x.id).concat('tracker')

  return (
    <div className="space-y-6">
      <PageHeader icon={<Bell className="size-6" />} title={t('mod.notifications.name')} subtitle={t('mod.notifications.desc')} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="space-y-4">
          <SectionTitle title="Réglages" />
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-ink">Notifications bureau</div>
              <div className="text-[11px] text-faint">Alertes système (hors app)</div>
            </div>
            <Toggle on={settings.desktop} onChange={(v) => void enableDesktop(v)} />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-ink">Seulement erreurs / alertes</div>
              <div className="text-[11px] text-faint">Pour les notifs bureau</div>
            </div>
            <Toggle
              on={settings.errorsOnlyDesktop}
              onChange={(v) => setSettings((s) => ({ ...s, errorsOnlyDesktop: v }))}
            />
          </div>

          <Field label="Modules suivis">
            <div className="space-y-1">
              {tappable.map((id) => (
                <label key={id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[12.5px] hover:bg-raised">
                  <input type="checkbox" checked={!settings.muted.includes(id)} onChange={() => toggleMute(id)} />
                  <ModuleIcon name={MODULE_BY_ID[id]?.icon ?? 'Bell'} className="size-3.5 text-faint" />
                  <span className="truncate">{t(MODULE_BY_ID[id]?.nameKey ?? id)}</span>
                </label>
              ))}
            </div>
          </Field>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <SectionTitle title={unread > 0 ? `Activité · ${unread} non lu(s)` : 'Activité'} />
            <button className="btn-quiet" onClick={markSeen} disabled={unread === 0}>
              <BellRing className="size-4" /> Tout marquer lu
            </button>
          </div>
          {visible.length === 0 ? (
            <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-faint">
              <Bell className="size-6 opacity-40" />
              Aucune activité pour l&apos;instant. Les événements des modules suivis apparaîtront ici.
            </p>
          ) : (
            <div className="max-h-[64vh] space-y-1 overflow-y-auto">
              {visible.map((f, i) => (
                <div
                  key={`${f.module}-${f.at}-${i}`}
                  className={cx(
                    'flex items-start gap-2 rounded-lg border border-line/[0.06] p-2.5',
                    f.at > seenAt && 'bg-accent/[0.04]'
                  )}
                >
                  <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', LEVEL_DOT[f.level] ?? 'bg-faint')} />
                  <ModuleIcon name={MODULE_BY_ID[f.module]?.icon ?? 'Bell'} className="mt-0.5 size-4 shrink-0 text-faint" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] text-ink">{f.text}</div>
                    <div className="text-[10.5px] text-faint">
                      {t(MODULE_BY_ID[f.module]?.nameKey ?? f.module)} · {new Date(f.at).toLocaleTimeString('fr-FR')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {feed.length > 0 && (
            <div className="flex justify-end">
              <button className="btn-ghost" onClick={() => setByModule({})}>
                <Trash2 className="size-4" /> Vider l&apos;affichage
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
