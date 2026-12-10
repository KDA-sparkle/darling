import { useState } from 'react'
import { blankSession, newId } from '@tracker-shared/defaults'
import {
  groupByGame,
  isSessionLive,
  moveItem,
  questsExpiringBefore,
  recommend,
  sessionEnd,
  sessionLoad,
  upcomingSessions,
  type Recommendation
} from '@tracker-shared/planner'
import { expiresAtMs, urgencyBucket } from '@tracker-shared/quests'
import { SessionSchema, type Session } from '@tracker-shared/schemas'
import { formatCountdown, formatMinutes, toWallTime, zonedWallTimeToUtc } from '@tracker-shared/time'
import { Icon } from '../components/Icons'
import { Confirm, CountdownChip, EmptyState, Field, Modal, PageHeader, Panel, Toggle, cx } from '../components/ui'
import { FIT_TONE, reasonText } from '../lib/reasons'
import { useApp } from '../lib/store'

export function Planner() {
  const { state, now, t, call, toast } = useApp()
  const [byGame, setByGame] = useState(false)
  const [editing, setEditing] = useState<Session | null>(null)
  const recs = recommend(state.quests, now)
  const sessions = upcomingSessions(state.sessions, now)
  const completed = state.sessions.filter((s) => s.completed)
  const next = sessions[0]
  const expiringBeforeNext = next ? questsExpiringBefore(state.quests, next, now).filter((q) => !next.questIds.includes(q.id)) : []

  const addToSession = async (session: Session, questId: string) => {
    if (session.questIds.includes(questId)) return
    if (await call('session:save', { ...session, questIds: [...session.questIds, questId] })) toast('ok', t('planner.added'))
  }

  const newSession = () => {
    const start = new Date(now.getTime() + 3600_000)
    start.setMinutes(0, 0, 0)
    setEditing({ ...blankSession(start), title: t('planner.defaultTitle') })
  }

  return (
    <>
      <PageHeader
        title={t('nav.planner')}
        subtitle={t('planner.subtitle')}
        actions={
          <button className="btn-primary" onClick={newSession}>
            <Icon.Plus size={16} />
            {t('planner.newSession')}
          </button>
        }
      />

      {expiringBeforeNext.length > 0 && next && (
        <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.07] px-4 py-3">
          <Icon.Alert className="mt-0.5 shrink-0 text-warn" size={18} />
          <div>
            <p className="font-medium text-warn">{t('planner.expireBeforeNext', { n: expiringBeforeNext.length, title: next.title || t('planner.untitledSession') })}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">{expiringBeforeNext.map((q) => q.title).join(' · ')}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-12 gap-5">
        <Panel
          title={t('planner.recommended')}
          icon="Target"
          className="col-span-7 max-[1150px]:col-span-12"
          actions={
            <label className="flex items-center gap-2 text-[12px] text-muted">
              <Toggle label={t('planner.groupByGame')} checked={byGame} onChange={setByGame} />
              {t('planner.groupByGame')}
            </label>
          }
        >
          <p className="mb-4 text-[12px] text-faint">{t('planner.howRanked')}</p>
          {recs.length === 0 ? (
            <EmptyState icon="Target" title={t('planner.noRecsTitle')} body={t('planner.noRecsBody')} />
          ) : byGame ? (
            <div className="space-y-5">
              {groupByGame(recs.map((r) => r.quest)).map((g) => (
                <div key={g.game || '-'}>
                  <p className="label mb-2 flex items-center gap-2">
                    <Icon.Gamepad size={13} />
                    {g.game || t('quest.noGame')}
                  </p>
                  <ol className="space-y-2">
                    {g.quests.map((q) => {
                      const r = recs.find((x) => x.quest.id === q.id)!
                      return <RecRow key={q.id} rank={recs.indexOf(r) + 1} rec={r} sessions={sessions} onAdd={addToSession} />
                    })}
                  </ol>
                </div>
              ))}
            </div>
          ) : (
            <ol className="space-y-2">
              {recs.map((r, i) => (
                <RecRow key={r.quest.id} rank={i + 1} rec={r} sessions={sessions} onAdd={addToSession} />
              ))}
            </ol>
          )}
          <p className="mt-4 text-[11.5px] text-faint">{t('planner.estimatesDisclaimer')}</p>
        </Panel>

        <div className="col-span-5 space-y-5 max-[1150px]:col-span-12">
          {sessions.length === 0 ? (
            <Panel title={t('planner.sessions')} icon="Route">
              <EmptyState icon="Route" title={t('planner.noSessionsTitle')} body={t('planner.noSessionsBody')} action={<button className="btn-primary" onClick={newSession}>{t('planner.newSession')}</button>} />
            </Panel>
          ) : (
            sessions.map((s) => <SessionCard key={s.id} session={s} onEdit={() => setEditing(s)} />)
          )}
          {completed.length > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-line/[0.06] px-4 py-3 text-[12.5px] text-muted">
              {t('planner.completedCount', { n: completed.length })}
              <button
                className="btn-quiet text-[12px]"
                onClick={async () => {
                  for (const s of completed) await call('session:delete', s.id)
                }}
              >
                {t('planner.clearCompleted')}
              </button>
            </div>
          )}
        </div>
      </div>

      {editing && <SessionEditor session={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function RecRow({ rank, rec, sessions, onAdd }: { rank: number; rec: Recommendation; sessions: Session[]; onAdd: (s: Session, id: string) => void }) {
  const { t, now, timeZone, state, editQuest } = useApp()
  const [picking, setPicking] = useState(false)
  const q = rec.quest
  return (
    <li className={cx('rounded-xl border bg-bg/40 p-3', rank === 1 ? 'border-accent/30' : 'border-line/[0.06]')}>
      <div className="flex items-center gap-3">
        <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg font-mono text-[12px] font-semibold', rank === 1 ? 'bg-accent text-[#0d0816]' : 'bg-line/[0.06] text-muted')}>{rank}</span>
        <button className="min-w-0 flex-1 truncate text-left font-medium hover:text-accent" onClick={() => editQuest(q.id)}>
          {q.title}
        </button>
        <CountdownChip expiresAt={q.deadline.expiresAt} bucket={urgencyBucket(q, now, timeZone, state.settings.soonThresholdHours)} now={now} />
        <div className="relative">
          <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => setPicking((v) => !v)} aria-expanded={picking} disabled={sessions.length === 0} title={sessions.length ? undefined : t('planner.createSessionFirst')}>
            <Icon.Plus size={13} />
            {t('planner.addTo')}
          </button>
          {picking && (
            <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-line/10 bg-raised p-1 shadow-card">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  disabled={s.questIds.includes(q.id)}
                  className="block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-line/5 disabled:opacity-40"
                  onClick={() => {
                    onAdd(s, q.id)
                    setPicking(false)
                  }}
                >
                  {s.title || t('planner.untitledSession')}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-10 text-[12px]">
        {rec.reasons.map((r, i) => (
          <li key={i} className={r.code === 'fit' ? FIT_TONE[r.fit] : 'text-muted'}>
            {reasonText(t, r)}
          </li>
        ))}
      </ul>
    </li>
  )
}

function SessionCard({ session: s, onEdit }: { session: Session; onEdit: () => void }) {
  const { t, state, now, call, locale, timeZone } = useApp()
  const [draft, setDraft] = useState('')
  const [confirm, setConfirm] = useState(false)
  const live = isSessionLive(s, now)
  const load = sessionLoad(s, state.quests)
  const over = load.minutes > s.durationMinutes
  const save = (patch: Partial<Session>) => call('session:save', { ...s, ...patch })
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })
  const start = Date.parse(s.startAt)

  return (
    <Panel
      featured={live}
      title={
        <span className="flex items-center gap-2">
          {live && <span className="h-2 w-2 animate-pulseDot rounded-full bg-ok" aria-label={t('planner.live')} />}
          {s.title || t('planner.untitledSession')}
        </span>
      }
      icon="Route"
      actions={
        <div className="flex gap-0.5">
          <button className="btn-quiet !p-1.5" aria-label={t('common.edit')} title={t('common.edit')} onClick={onEdit}>
            <Icon.Edit size={15} />
          </button>
          <button className="btn-quiet !p-1.5 hover:!text-danger" aria-label={t('common.delete')} title={t('common.delete')} onClick={() => setConfirm(true)}>
            <Icon.Trash size={15} />
          </button>
        </div>
      }
    >
      <p className="-mt-2 mb-3 text-[12.5px] text-muted">
        {fmt.format(new Date(start))} · {formatMinutes(s.durationMinutes)}
        {!live && start > now.getTime() && <span className="text-faint"> · {t('dash.startsIn', { v: formatCountdown(start - now.getTime()) })}</span>}
      </p>

      <div className="mb-3">
        <div className="mb-1 flex justify-between text-[11.5px]">
          <span className="text-muted">{t('planner.loadLabel')}</span>
          <span className={cx('font-mono', over ? 'text-danger' : 'text-faint')}>
            {formatMinutes(load.minutes)} / {formatMinutes(s.durationMinutes)}
            {load.unknown > 0 && ` + ${load.unknown}?`}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-line/[0.07]">
          <div className={cx('h-full rounded-full', over ? 'bg-danger' : 'bg-accent')} style={{ width: `${Math.min(100, (load.minutes / s.durationMinutes) * 100)}%` }} />
        </div>
        {over && <p className="mt-1 text-[11.5px] text-danger">{t('planner.overloaded')}</p>}
      </div>

      {s.questIds.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line/10 px-3 py-4 text-center text-[12.5px] text-faint">{t('planner.sessionEmpty')}</p>
      ) : (
        <ol className="space-y-1.5">
          {s.questIds.map((id, i) => {
            const q = state.quests.find((x) => x.id === id)
            if (!q) return null
            const exp = expiresAtMs(q)
            const expiresBefore = exp !== null && exp < start
            const expiresDuring = exp !== null && exp >= start && exp < sessionEnd(s)
            return (
              <li key={id} className="flex items-center gap-2 rounded-lg border border-line/[0.06] bg-bg/40 px-2 py-1.5">
                <span className="w-4 text-center font-mono text-[11px] text-faint">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px]">{q.title}</span>
                  {(expiresBefore || expiresDuring) && (
                    <span className={cx('block text-[11px]', expiresBefore ? 'text-danger' : 'text-warn')}>
                      {expiresBefore ? t('planner.expiresBeforeSession') : t('planner.expiresDuringSession')}
                    </span>
                  )}
                </span>
                <button className="btn-quiet !p-1" disabled={i === 0} aria-label={t('common.moveUp')} onClick={() => save({ questIds: moveItem(s.questIds, i, i - 1) })}>
                  <Icon.ChevronUp size={14} />
                </button>
                <button className="btn-quiet !p-1" disabled={i === s.questIds.length - 1} aria-label={t('common.moveDown')} onClick={() => save({ questIds: moveItem(s.questIds, i, i + 1) })}>
                  <Icon.ChevronDown size={14} />
                </button>
                <button className="btn-quiet !p-1" aria-label={t('common.remove')} onClick={() => save({ questIds: s.questIds.filter((x) => x !== id) })}>
                  <Icon.X size={14} />
                </button>
              </li>
            )
          })}
        </ol>
      )}

      <div className="mt-4">
        <span className="label mb-1.5 block">{t('planner.checklist')}</span>
        <ul className="space-y-1">
          {s.checklist.map((c) => (
            <li key={c.id} className="flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                checked={c.done}
                aria-label={c.text}
                className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                onChange={(e) => save({ checklist: s.checklist.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x)) })}
              />
              <span className={cx('flex-1', c.done && 'text-faint line-through')}>{c.text}</span>
              <button className="text-faint hover:text-danger" aria-label={t('common.remove')} onClick={() => save({ checklist: s.checklist.filter((x) => x.id !== c.id) })}>
                <Icon.X size={12} />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim() || s.checklist.length >= 50) return
            void save({ checklist: [...s.checklist, { id: newId(), text: draft.trim().slice(0, 300), done: false }] })
            setDraft('')
          }}
        >
          <input className="input !py-1.5" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('planner.checklistPlaceholder')} maxLength={300} />
          <button className="btn-ghost !py-1.5" type="submit">
            {t('common.add')}
          </button>
        </form>
      </div>

      <div className="mt-4 flex justify-end">
        <button className="btn-ghost" onClick={() => save({ completed: true })}>
          <Icon.Check size={15} />
          {t('planner.markCompleted')}
        </button>
      </div>
      {confirm && (
        <Confirm danger title={t('planner.deleteTitle')} body={t('planner.deleteBody')} confirmLabel={t('common.delete')} onClose={() => setConfirm(false)} onConfirm={() => call('session:delete', s.id)} />
      )}
    </Panel>
  )
}

function SessionEditor({ session, onClose }: { session: Session; onClose: () => void }) {
  const { t, call, toast, timeZone } = useApp()
  const [s, setS] = useState(session)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal
      title={t('planner.sessionEditor')}
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn-primary"
            onClick={async () => {
              const parsed = SessionSchema.safeParse({ ...s, title: s.title.trim() || t('planner.untitledSession') })
              if (!parsed.success) {
                setError(parsed.error.issues[0]?.message ?? 'Invalid')
                return
              }
              if (await call('session:save', parsed.data)) {
                toast('ok', t('planner.sessionSaved'))
                onClose()
              }
            }}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
        <Field label={t('planner.sessionTitle')}>
          <input className="input" value={s.title} maxLength={120} onChange={(e) => setS({ ...s, title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('planner.start')} hint={timeZone}>
            <input
              type="datetime-local"
              className="input"
              value={toWallTime(new Date(s.startAt), timeZone)}
              onChange={(e) => e.target.value && setS({ ...s, startAt: zonedWallTimeToUtc(e.target.value, timeZone).toISOString() })}
            />
          </Field>
          <Field label={t('planner.duration')}>
            <input
              type="number"
              min={5}
              max={1440}
              step={5}
              className="input"
              value={s.durationMinutes}
              onChange={(e) => setS({ ...s, durationMinutes: Math.max(5, Math.min(1440, Math.round(Number(e.target.value) || 5))) })}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2.5">
          <Toggle label={t('planner.notifyStart')} checked={s.notify} onChange={(v) => setS({ ...s, notify: v })} />
          <span className="text-muted">{t('planner.notifyStart')}</span>
        </label>
      </div>
    </Modal>
  )
}
