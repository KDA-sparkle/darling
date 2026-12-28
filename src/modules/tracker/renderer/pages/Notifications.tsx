import { useState } from 'react'
import { isActive } from '@tracker-shared/quests'
import { computeReminders, reminderViews, type ReminderView } from '@tracker-shared/reminders'
import { ReminderOffsets } from '@tracker-shared/schemas'
import { isInQuietHours } from '@tracker-shared/time'
import { fmtOffset } from '../components/QuestEditor'
import { Icon } from '../components/Icons'
import { EmptyState, PageHeader, Panel, Toggle, cx } from '../components/ui'
import { useApp } from '../lib/store'

export function NotificationSettings() {
  const { state, t, call, timeZone, now } = useApp()
  const n = state.settings.notifications
  const [custom, setCustom] = useState('')
  const update = (patch: Partial<typeof n>) => call('settings:update', { notifications: patch })
  const quietNow = n.quietHours.enabled && isInQuietHours(now, n.quietHours.start, n.quietHours.end, timeZone)
  const customOffsets = n.defaultReminderMinutes.filter((m) => !(ReminderOffsets as readonly number[]).includes(m))

  return (
    <div className="space-y-5">
      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block font-medium">{t('notif.enabled')}</span>
          <span className="text-[12px] text-faint">{t('notif.enabledHint')}</span>
        </span>
        <Toggle label={t('notif.enabled')} checked={n.enabled} onChange={(v) => update({ enabled: v })} />
      </label>

      <div>
        <span className="label mb-2 block">{t('notif.defaultIntervals')}</span>
        <div className="flex flex-wrap gap-2">
          {ReminderOffsets.map((m) => {
            const on = n.defaultReminderMinutes.includes(m)
            return (
              <button
                key={m}
                aria-pressed={on}
                className={cx('btn-ghost !py-1.5', on && '!border-accent/50 !bg-accent/15')}
                onClick={() => update({ defaultReminderMinutes: on ? n.defaultReminderMinutes.filter((x) => x !== m) : [...n.defaultReminderMinutes, m] })}
              >
                {on && <Icon.Check size={13} />}
                {t('reminders.before', { v: fmtOffset(m) })}
              </button>
            )
          })}
          {customOffsets.map((m) => (
            <span key={m} className="chip border-accent/30 bg-accent/10 !py-1.5">
              {t('reminders.before', { v: fmtOffset(m) })}
              <button aria-label={t('common.remove')} onClick={() => update({ defaultReminderMinutes: n.defaultReminderMinutes.filter((x) => x !== m) })}>
                <Icon.X size={11} />
              </button>
            </span>
          ))}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const mins = Math.round(Number(custom) * 60)
              if (mins >= 1 && mins <= 43200 && !n.defaultReminderMinutes.includes(mins) && n.defaultReminderMinutes.length < 8) {
                void update({ defaultReminderMinutes: [...n.defaultReminderMinutes, mins] })
              }
              setCustom('')
            }}
          >
            <input type="number" step="0.25" min="0.25" className="input !w-24 !py-1.5" placeholder={t('reminders.hours')} aria-label={t('notif.customInterval')} value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn-ghost !py-1.5" type="submit">
              {t('notif.addCustom')}
            </button>
          </form>
        </div>
      </div>

      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block font-medium">{t('notif.sessionStart')}</span>
          <span className="text-[12px] text-faint">{t('notif.sessionStartHint')}</span>
        </span>
        <Toggle label={t('notif.sessionStart')} checked={n.sessionStartReminder} onChange={(v) => update({ sessionStartReminder: v })} />
      </label>

      <div className="panel-raised p-4">
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className="block font-medium">{t('notif.quiet')}</span>
            <span className="text-[12px] text-faint">{t('notif.quietHint')}</span>
          </span>
          <Toggle label={t('notif.quiet')} checked={n.quietHours.enabled} onChange={(v) => update({ quietHours: { ...n.quietHours, enabled: v } })} />
        </div>
        {n.quietHours.enabled && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="text-muted">{t('notif.from')}</span>
            <input type="time" className="input !w-auto !py-1.5" aria-label={t('notif.from')} value={n.quietHours.start} onChange={(e) => e.target.value && update({ quietHours: { ...n.quietHours, start: e.target.value } })} />
            <span className="text-muted">{t('notif.to')}</span>
            <input type="time" className="input !w-auto !py-1.5" aria-label={t('notif.to')} value={n.quietHours.end} onChange={(e) => e.target.value && update({ quietHours: { ...n.quietHours, end: e.target.value } })} />
            <span className="font-mono text-[11px] text-faint">{timeZone}</span>
            {quietNow && <span className="chip border-warn/30 bg-warn/10 text-warn">{t('notif.quietActive')}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

export function Notifications() {
  const { state, now, t, call, toast, locale, timeZone, editQuest } = useApp()
  const specs = computeReminders(state.quests, state.sessions, state.settings)
  const views = reminderViews(specs, state.reminders, now)
  const pending = views.filter((v) => v.state === 'fired' || v.state === 'snoozed')
  const upcoming = views.filter((v) => v.state === 'upcoming').slice(0, 12)
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })
  const questsWithDeadline = state.quests.filter((q) => isActive(q))

  const label = (v: ReminderView) =>
    v.kind === 'session' ? t('notif.kind.session', { title: v.label || t('planner.untitledSession') }) : t('notif.kind.expiry', { title: v.label, v: fmtOffset(v.offsetMinutes) })

  return (
    <>
      <PageHeader
        title={t('nav.notifications')}
        subtitle={t('notif.subtitle')}
        actions={
          <button
            className="btn-ghost"
            onClick={async () => {
              const r = await call('reminder:preview')
              if (r) toast(r.shown ? 'ok' : 'error', r.shown ? t('notif.previewSent') : t(r.muted ? 'notif.previewMuted' : 'notif.previewFailed'))
            }}
          >
            <Icon.Bell size={15} />
            {t('notif.preview')}
          </button>
        }
      />
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-7 space-y-5 max-[1150px]:col-span-12">
          <Panel title={t('notif.pending')} icon="Bell">
            {pending.length === 0 ? (
              <p className="text-muted">{t('notif.noPending')}</p>
            ) : (
              <ul className="space-y-2">
                {pending.map((v) => (
                  <li key={v.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/[0.06] bg-bg/40 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]">{label(v)}</span>
                      <span className="text-[11.5px] text-faint">
                        {v.state === 'snoozed' && v.record?.snoozeUntil ? t('notif.snoozedUntil', { v: fmt.format(new Date(v.record.snoozeUntil)) }) : t('notif.firedAt', { v: fmt.format(new Date(v.record!.at)) })}
                      </span>
                    </span>
                    {[15, 60, 240].map((m) => (
                      <button key={m} className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => call('reminder:snooze', { key: v.key, minutes: m })}>
                        <Icon.Snooze size={13} />
                        {fmtOffset(m)}
                      </button>
                    ))}
                    <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => call('reminder:handle', { key: v.key })}>
                      <Icon.Check size={13} />
                      {t('notif.handled')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={t('notif.upcoming')} icon="Clock">
            {upcoming.length === 0 ? (
              <EmptyState icon="Bell" title={t('notif.noUpcomingTitle')} body={t('notif.noUpcomingBody')} />
            ) : (
              <ul className="divide-y divide-line/[0.05]">
                {upcoming.map((v) => (
                  <li key={v.key} className="flex items-center gap-3 py-2">
                    <Icon.Bell size={14} className="text-faint" />
                    <span className="min-w-0 flex-1 truncate">{label(v)}</span>
                    <span className="font-mono text-[11.5px] text-muted">{v.fireAt <= now.getTime() ? t('notif.dueNow') : fmt.format(new Date(v.fireAt))}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11.5px] text-faint">{t('notif.onlyKnownDeadlines')}</p>
          </Panel>
        </div>

        <div className="col-span-5 space-y-5 max-[1150px]:col-span-12">
          <Panel title={t('notif.settings')} icon="Sliders">
            <NotificationSettings />
          </Panel>
          <Panel title={t('notif.perQuest')} icon="Scroll">
            {questsWithDeadline.length === 0 ? (
              <p className="text-muted">{t('notif.noQuests')}</p>
            ) : (
              <ul className="space-y-1.5">
                {questsWithDeadline.map((q) => (
                  <li key={q.id} className="flex items-center gap-3">
                    <button className="min-w-0 flex-1 truncate text-left text-[12.5px] hover:text-accent" onClick={() => editQuest(q.id)}>
                      {q.title}
                    </button>
                    {q.deadline.expiresAt === null && <span className="text-[11px] text-faint">{t('notif.noDeadline')}</span>}
                    <Toggle label={t('reminders.enabledForQuest')} checked={q.notificationsEnabled} disabled={q.deadline.expiresAt === null} onChange={(v) => call('quest:save', { ...q, notificationsEnabled: v })} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
