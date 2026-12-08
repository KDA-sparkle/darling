import { currentOrNextSession, isSessionLive, nextRecommendation, sessionLoad } from '@tracker-shared/planner'
import { byDeadline, groupByUrgency, isActive, isExpired, isOpen, urgencyBucket } from '@tracker-shared/quests'
import { formatCountdown, formatMinutes } from '@tracker-shared/time'
import { Icon } from '../components/Icons'
import { UrgencyRadar } from '../components/UrgencyRadar'
import { CountdownChip, EmptyState, Panel, ProvenanceBadge, Stat, cx } from '../components/ui'
import { useApp } from '../lib/store'
import { FIT_TONE, reasonText } from '../lib/reasons'

export function Dashboard() {
  const { state, now, timeZone, t, locale, setPage, editQuest } = useApp()
  const soonH = state.settings.soonThresholdHours
  const active = state.quests.filter(isActive)
  const open = state.quests.filter(isOpen)
  const groups = groupByUrgency(open, now, timeZone, soonH)
  const awaiting = state.quests.filter((q) => q.status === 'awaiting-claim')
  const rec = nextRecommendation(state.quests, now)
  const session = currentOrNextSession(state.sessions, now)
  const upcoming = open.filter((q) => q.deadline.expiresAt && !isExpired(q, now)).sort(byDeadline).slice(0, 6)
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })

  if (state.quests.length === 0) {
    return (
      <>
        <Header />
        <div className="panel edge">
          <EmptyState
            icon="Radar"
            title={t('dash.emptyTitle')}
            body={t('dash.emptyBody')}
            action={
              <div className="flex gap-2">
                <button className="btn-primary" onClick={() => editQuest(null)}>
                  <Icon.Plus size={16} />
                  {t('quest.new')}
                </button>
                <button className="btn-ghost" onClick={() => setPage('lab')}>
                  <Icon.Flask size={16} />
                  {t('dash.tryLab')}
                </button>
              </div>
            }
          />
        </div>
      </>
    )
  }

  return (
    <>
      <Header />
      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2">
        <Stat label={t('dash.stat.active')} value={active.length} icon="Scroll" hint={t('dash.stat.activeHint', { n: open.length })} />
        <Stat label={t('dash.stat.expiring')} value={groups.soon.length + groups.today.length} tone={groups.soon.length ? 'text-danger' : 'text-warn'} icon="Hourglass" hint={t('dash.stat.expiringHint', { soon: groups.soon.length, today: groups.today.length })} />
        <Stat label={t('dash.stat.awaiting')} value={awaiting.length} tone="text-ok" icon="Gem" hint={t('dash.stat.awaitingHint')} />
        <Stat label={t('dash.stat.noDeadline')} value={groups.none.length} tone="text-muted" icon="Info" hint={t('dash.stat.noDeadlineHint')} />
      </div>

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12">
          <UrgencyRadar />
        </div>

        <Panel title={t('dash.next')} icon="Target" className="col-span-7 max-[1100px]:col-span-12" actions={<button className="btn-quiet text-[12px]" onClick={() => setPage('planner')}>{t('dash.openPlanner')} <Icon.ChevronRight size={14} /></button>}>
          {rec ? (
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <button className="truncate text-left font-display text-[19px] font-semibold hover:text-accent" onClick={() => editQuest(rec.quest.id)}>
                    {rec.quest.title}
                  </button>
                  <p className="text-muted">{rec.quest.game || t('quest.noGame')}</p>
                </div>
                <CountdownChip expiresAt={rec.quest.deadline.expiresAt} bucket={urgencyBucket(rec.quest, now, timeZone, soonH)} now={now} />
              </div>
              <ul className="mt-4 space-y-1.5">
                {rec.reasons.map((r, i) => (
                  <li key={i} className={cx('flex items-center gap-2 text-[12.5px]', r.code === 'fit' ? FIT_TONE[r.fit] : 'text-muted')}>
                    <Icon.ChevronRight size={13} className="text-faint" />
                    {reasonText(t, r)}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[11.5px] text-faint">{t('planner.estimatesDisclaimer')}</p>
            </div>
          ) : (
            <p className="text-muted">{t('dash.nothingNext')}</p>
          )}
        </Panel>

        <Panel title={t('dash.session')} icon="Route" className="col-span-5 max-[1100px]:col-span-12">
          {session ? (
            <div>
              <div className="flex items-center gap-2">
                {isSessionLive(session, now) && (
                  <span className="chip border-ok/40 bg-ok/10 text-ok">
                    <span className="h-1.5 w-1.5 animate-pulseDot rounded-full bg-ok" />
                    {t('planner.live')}
                  </span>
                )}
                <span className="font-display text-[17px] font-semibold">{session.title || t('planner.untitledSession')}</span>
              </div>
              <p className="mt-1 text-muted">
                {fmt.format(new Date(session.startAt))} · {formatMinutes(session.durationMinutes)}
                {!isSessionLive(session, now) && ` · ${t('dash.startsIn', { v: formatCountdown(Date.parse(session.startAt) - now.getTime()) })}`}
              </p>
              <ul className="mt-3 space-y-1">
                {session.questIds.slice(0, 5).map((id, i) => {
                  const q = state.quests.find((x) => x.id === id)
                  return q ? (
                    <li key={id} className="flex items-center gap-2 text-[12.5px]">
                      <span className="w-4 font-mono text-faint">{i + 1}</span>
                      <span className="truncate">{q.title}</span>
                    </li>
                  ) : null
                })}
              </ul>
              {(() => {
                const load = sessionLoad(session, state.quests)
                return (
                  <p className="mt-3 text-[12px] text-faint">
                    {t('planner.load', { v: formatMinutes(load.minutes), d: formatMinutes(session.durationMinutes) })}
                    {load.unknown > 0 && ` · ${t('planner.loadUnknown', { n: load.unknown })}`}
                  </p>
                )
              })()}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted">{t('dash.noSession')}</p>
              <button className="btn-ghost" onClick={() => setPage('planner')}>
                {t('planner.newSession')}
              </button>
            </div>
          )}
        </Panel>

        <Panel title={t('dash.deadlines')} icon="Clock" className="col-span-7 max-[1100px]:col-span-12">
          {upcoming.length ? (
            <ul className="divide-y divide-line/[0.05]">
              {upcoming.map((q) => (
                <li key={q.id} className="flex items-center gap-3 py-2">
                  <button className="min-w-0 flex-1 truncate text-left hover:text-accent" onClick={() => editQuest(q.id)}>
                    {q.title}
                  </button>
                  <span className="hidden font-mono text-[11.5px] text-faint md:inline">{fmt.format(new Date(q.deadline.expiresAt!))}</span>
                  <ProvenanceBadge source={q.deadline.source} compact />
                  <CountdownChip expiresAt={q.deadline.expiresAt} bucket={urgencyBucket(q, now, timeZone, soonH)} now={now} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{t('dash.noDeadlines')}</p>
          )}
        </Panel>

        <Panel title={t('dash.recentReminders')} icon="Bell" className="col-span-5 max-[1100px]:col-span-12" actions={<button className="btn-quiet text-[12px]" onClick={() => setPage('notifications')}>{t('dash.manage')} <Icon.ChevronRight size={14} /></button>}>
          {state.recentReminders.length ? (
            <ul className="space-y-2">
              {state.recentReminders.slice(0, 5).map((r) => (
                <li key={r.key + r.firedAt} className="rounded-lg border border-line/[0.05] bg-bg/40 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-medium">{r.title}</span>
                    <span className="shrink-0 font-mono text-[10.5px] text-faint">{fmt.format(new Date(r.firedAt))}</span>
                  </div>
                  <p className="truncate text-[12px] text-muted">{r.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{t('dash.noReminders')}</p>
          )}
        </Panel>
      </div>
    </>
  )
}

function Header() {
  const { t } = useApp()
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <p className="label mb-1 text-accent/80">{t('dash.kicker')}</p>
        <h1 className="flicker font-display text-[30px] font-semibold tracking-wide">
          <span className="mr-2 text-accent/70">♡</span>
          {t('nav.dashboard')}
        </h1>
      </div>
      <span className="chip border-accent/30 bg-accent/10 text-accent">
        <Icon.Heart filled size={12} className="animate-heartbeat" />
        {t('dash.manualMode')}
      </span>
    </div>
  )
}
