import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bell, BellRing, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { MODULE_BY_ID, type ModuleId } from '@shared/modules'
import { fromPageSettings, type NotifItem, type NotifSettings, type NotifState } from '@shared/notify'

// Modules whose lines the main process follows (tracker reminders are read here).
const FOLLOWED: ModuleId[] = [
  'greeter',
  'tickets',
  'twitch',
  'badges',
  'autobump',
  'servermod',
  'questfarm',
  'scheduler',
  'tracker',
  'activity'
]

const LEVEL_DOT: Record<string, string> = {
  error: 'bg-danger',
  warn: 'bg-warn',
  ok: 'bg-ok',
  love: 'bg-accent'
}
const SEEN_KEY = 'darling.notifications.seen'
const LEGACY_KEY = 'darling.notifications.v1'
const DEFAULTS: NotifSettings = { desktop: false, muted: [], errorsOnlyDesktop: true }

// The settings used to live in this page: hand them over once, at app start.
async function handOverSettings(): Promise<void> {
  const raw = localStorage.getItem(LEGACY_KEY)
  if (!raw) return
  const state = await window.notifcenter.get()
  if (!state.stored) await window.notifcenter.set(fromPageSettings(raw))
  localStorage.removeItem(LEGACY_KEY)
}
const handedOver = handOverSettings().catch(() => {})

export function Notifications(): ReactNode {
  const {
    t,
    settings: { lang }
  } = useApp()
  const [items, setItems] = useState<NotifItem[]>([])
  const [reminders, setReminders] = useState<NotifItem[]>([])
  const [state, setState] = useState<NotifState | null>(null)
  const [settings, setSettings] = useState<NotifSettings>(DEFAULTS)
  const [seenAt, setSeenAt] = useState<number>(() => Number(localStorage.getItem(SEEN_KEY) || 0))
  const [test, setTest] = useState<{ ok: boolean; error?: string } | 'sending' | null>(null)

  // Quest Tracker exposes its own IPC bridge (window.dqm) with a different
  // shape: tap its recent fired reminders so quest deadlines reach this feed too.
  // It sends its own desktop notification, so nothing is sent from here.
  const absorbTracker = (st: { recentReminders?: { title?: string; body?: string; firedAt?: string }[] }): void => {
    setReminders(
      (st.recentReminders ?? [])
        .filter((r) => r && r.firedAt)
        .map((r) => ({
          module: 'tracker' as ModuleId,
          level: 'love',
          text: [r.title, r.body].filter(Boolean).join(', '),
          at: Date.parse(r.firedAt as string)
        }))
        .filter((f) => !Number.isNaN(f.at))
    )
  }

  useEffect(() => {
    const offs: (() => void)[] = []
    const live: NotifItem[] = []
    offs.push(
      window.notifcenter.onItem((item) => {
        live.push(item)
        setItems((prev) => [...prev, item].slice(-500))
      })
    )
    void handedOver
      .then(() => window.notifcenter.get())
      .then((s) => {
        setState(s)
        setSettings(s.settings)
        const known = new Set(s.feed.map((f) => `${f.module}:${f.at}:${f.text}`))
        setItems([...s.feed, ...live.filter((f) => !known.has(`${f.module}:${f.at}:${f.text}`))])
      })
      .catch(() => {})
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
    }
  }, [])

  const feed = useMemo<NotifItem[]>(() => {
    const all = [...items, ...reminders]
    all.sort((a, b) => b.at - a.at)
    return all.slice(0, 500)
  }, [items, reminders])

  const visible = feed.filter((f) => !settings.muted.includes(f.module))
  const unread = visible.filter((f) => f.at > seenAt).length

  const markSeen = (): void => {
    const now = Date.now()
    setSeenAt(now)
    localStorage.setItem(SEEN_KEY, String(now))
  }
  const change = (patch: Partial<NotifSettings>): void => {
    setSettings((s) => ({ ...s, ...patch }))
    void window.notifcenter.set(patch).then(setSettings)
  }
  const toggleMute = (id: ModuleId): void =>
    change({ muted: settings.muted.includes(id) ? settings.muted.filter((m) => m !== id) : [...settings.muted, id] })
  const sendTest = async (): Promise<void> => {
    setTest('sending')
    const result = await window.notifcenter.test().catch((e: Error) => ({ ok: false, error: e.message }))
    setTest(result)
    // the Windows switches may have changed since the page opened
    void window.notifcenter.get().then(setState)
  }
  const sends = !settings.desktop ? 'nt.sendsOff' : settings.errorsOnlyDesktop ? 'nt.sendsErrors' : 'nt.sendsAll'
  const blocked =
    state && !state.supported ? 'nt.unsupported' : state?.blocked === 'all' ? 'nt.blockedAll' : state?.blocked === 'app' ? 'nt.blockedApp' : null

  return (
    <div className="space-y-6">
      <PageHeader icon={<Bell className="size-6" />} title={t('mod.notifications.name')} subtitle={t('mod.notifications.desc')} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="space-y-4">
          <SectionTitle title={t('nt.settings')} />
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-ink">{t('nt.desktop')}</div>
              <div className="text-[11px] text-faint">{t('nt.desktopHint')}</div>
            </div>
            <Toggle on={settings.desktop} onChange={(v) => change({ desktop: v })} />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] text-ink">{t('nt.errorsOnly')}</div>
              <div className="text-[11px] text-faint">{t('nt.errorsOnlyHint')}</div>
            </div>
            <Toggle
              on={settings.errorsOnlyDesktop}
              onChange={(v) => change({ errorsOnlyDesktop: v })}
            />
          </div>

          <div className="space-y-2 rounded-lg border border-line/[0.08] bg-raised/40 p-3 text-[12px]">
            <p className="text-ink">{t(sends)}</p>
            <p className="text-faint">{t('nt.alwaysSent')}</p>
            {blocked && <p className="text-danger">{t(blocked)}</p>}
            <p className="text-faint">{t('nt.dnd')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-quiet" onClick={() => void sendTest()} disabled={test === 'sending'}>
                <BellRing className="size-4" /> {t('nt.test')}
              </button>
              {test && test !== 'sending' && (
                <span role="status" className={test.ok ? 'text-ok' : 'text-danger'}>
                  {test.ok ? t('nt.testOk') : t('nt.testFail', { error: test.error ?? '?' })}
                </span>
              )}
            </div>
          </div>

          <Field label={t('nt.modules')}>
            <div className="grid grid-cols-1 gap-x-2 gap-y-1 sm:grid-cols-2 lg:grid-cols-1">
              {FOLLOWED.map((id) => (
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
            <SectionTitle title={unread > 0 ? t('nt.unread', { n: unread }) : t('nt.activity')} />
            <button className="btn-quiet" onClick={markSeen} disabled={unread === 0}>
              <BellRing className="size-4" /> {t('nt.markRead')}
            </button>
          </div>
          {visible.length === 0 ? (
            <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-faint">
              <Bell className="size-6 opacity-40" />
              {t('nt.empty')}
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
                    <div className="text-[12.5px] text-ink">{f.context ? `${f.context} : ${f.text}` : f.text}</div>
                    <div className="text-[10.5px] text-faint">
                      {t(MODULE_BY_ID[f.module]?.nameKey ?? f.module)} · {new Date(f.at).toLocaleTimeString(lang)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {feed.length > 0 && (
            <div className="flex justify-end">
              <button
                className="btn-ghost"
                onClick={() => {
                  setItems([])
                  setReminders([])
                }}
              >
                <Trash2 className="size-4" /> {t('nt.clear')}
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
