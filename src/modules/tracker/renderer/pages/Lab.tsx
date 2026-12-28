import { useEffect, useState } from 'react'
import { LAB_SCENARIOS, makeLabQuest, SIM_LABEL } from '@tracker-shared/lab'
import { recommend } from '@tracker-shared/planner'
import { checklistProgress, urgencyBucket } from '@tracker-shared/quests'
import { LabQuestSchema, type LabQuest } from '@tracker-shared/schemas'
import { formatCountdown, toWallTime } from '@tracker-shared/time'
import { newId } from '@tracker-shared/defaults'
import { Icon } from '../components/Icons'
import { BUCKET_TONE, Confirm, EmptyState, Field, Modal, PageHeader, Panel, ProgressBar, Select, SimBadge, Toggle, cx } from '../components/ui'
import { CATEGORIES } from '../lib/labels'
import { FIT_TONE, reasonText } from '../lib/reasons'
import { useApp } from '../lib/store'

const STEPS: [number, string][] = [
  [-60, '−1h'],
  [15, '+15m'],
  [60, '+1h'],
  [360, '+6h'],
  [1440, '+1d']
]

export function Lab() {
  const { lab, call, t, toast, locale, state } = useApp()
  const [editing, setEditing] = useState<LabQuest | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    void call('lab:get')
  }, [call])

  if (!lab) return <p className="text-faint">…</p>

  const simNow = new Date(lab.simNow)
  const fmtUtc = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
  const recs = recommend(lab.quests, simNow)

  return (
    <>
      <PageHeader
        title={t('nav.lab')}
        subtitle={t('lab.subtitle')}
        actions={
          <>
            <button
              className="btn-ghost"
              onClick={async () => {
                const r = await call('lab:import')
                if (r?.ok) toast('ok', t('lab.imported', { v: r.summary ?? '' }))
                else if (r && r.reason !== 'cancelled') toast('error', r.message ?? t('common.invalidFile'))
              }}
            >
              <Icon.Upload size={15} />
              {t('lab.importFixture')}
            </button>
            <button
              className="btn-ghost"
              onClick={async () => {
                const r = await call('lab:export')
                if (r?.ok) toast('ok', t('common.exported'))
              }}
            >
              <Icon.Download size={15} />
              {t('lab.exportFixture')}
            </button>
            <button className="btn-danger" onClick={() => setConfirmReset(true)}>
              <Icon.Refresh size={15} />
              {t('lab.reset')}
            </button>
          </>
        }
      />

      <div className="sim-stripes mb-5 flex items-center gap-3 rounded-xl border border-warn/30 px-4 py-3">
        <SimBadge />
        <p className="text-[12.5px] text-muted">{t('lab.banner')}</p>
      </div>

      <div className="grid grid-cols-12 gap-5">
        <Panel title={t('lab.clock')} icon="Clock" className="col-span-5 max-[1150px]:col-span-12" featured>
          <div className="rounded-xl border border-warn/20 bg-bg/50 p-4 text-center">
            <p className="label !text-warn/80">{t('lab.simulatedTime')}</p>
            <p className="mt-1 font-mono text-[22px] text-ink">{fmtUtc.format(simNow)}</p>
            <p className="font-mono text-[11px] text-faint">UTC · {SIM_LABEL}</p>
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {STEPS.map(([m, l]) => (
              <button key={m} className="btn-ghost !px-2.5 !py-1.5 font-mono text-[12px]" onClick={() => call('lab:advance', { minutes: m })}>
                {m < 0 ? <Icon.Rewind size={13} /> : <Icon.FastForward size={13} />}
                {l}
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input
              type="datetime-local"
              className="input"
              aria-label={t('lab.setClock')}
              value={toWallTime(simNow, 'UTC')}
              onChange={(e) => e.target.value && call('lab:set-clock', { simNow: `${e.target.value}:00.000Z` })}
            />
            <span className="font-mono text-[11px] text-faint">UTC</span>
          </div>
          <button className="btn-primary mt-4 w-full" onClick={() => call('lab:progress-tick')}>
            <Icon.Pulse size={15} />
            {t('lab.progressTick')}
          </button>
          <p className="mt-2 text-[11.5px] text-faint">{t('lab.progressTickHint')}</p>
        </Panel>

        <Panel title={t('lab.scenarios')} icon="Flask" className="col-span-7 max-[1150px]:col-span-12">
          <div className="grid grid-cols-2 gap-2">
            {LAB_SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                onClick={async () => {
                  if (await call('lab:load-scenario', sc.id)) toast('info', t('lab.loaded', { v: t(`lab.sc.${sc.id}`) }))
                }}
                className={cx(
                  'rounded-xl border px-3 py-2.5 text-left transition hover:border-accent/40 hover:bg-accent/5',
                  lab.scenarioId === sc.id ? 'border-accent/50 bg-accent/10' : 'border-line/[0.07] bg-bg/40'
                )}
              >
                <span className="block text-[13px] font-medium">{t(`lab.sc.${sc.id}`)}</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-faint">{t(`lab.sc.${sc.id}.desc`)}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel
          title={t('lab.quests')}
          icon="Scroll"
          className="col-span-8 max-[1150px]:col-span-12"
          actions={
            <button
              className="btn-ghost !py-1.5"
              onClick={() =>
                setEditing(
                  makeLabQuest(
                    { id: `sim-${newId().slice(0, 8)}`, title: t('lab.newQuestTitle'), game: 'Synthetic', category: 'play', expiresInMinutes: 120, estimatedMinutes: 15, simProgress: 0, rewardName: 'Synthetic reward', rewardType: 'other' },
                    lab.simNow
                  )
                )
              }
            >
              <Icon.Plus size={14} />
              {t('lab.newQuest')}
            </button>
          }
        >
          {lab.quests.length === 0 ? (
            <EmptyState icon="Flask" title={t('lab.emptyTitle')} body={t('lab.emptyBody')} />
          ) : (
            <ul className="space-y-2">
              {lab.quests.map((q) => {
                const bucket = urgencyBucket(q, simNow, 'UTC', state.settings.soonThresholdHours)
                const tone = BUCKET_TONE[bucket]
                const check = checklistProgress(q)
                return (
                  <li key={q.id} className="sim-stripes rounded-xl border border-warn/15 bg-bg/40 p-3">
                    <div className="flex items-center gap-2">
                      <SimBadge />
                      <span className="min-w-0 flex-1 truncate font-medium">{q.title}</span>
                      <span className={cx('chip font-mono', tone.ring, tone.text)}>
                        {q.deadline.expiresAt ? (bucket === 'expired' ? t('deadline.expired') : formatCountdown(Date.parse(q.deadline.expiresAt) - simNow.getTime())) : t('deadline.none')}
                      </span>
                      <span className={cx('chip', tone.ring, tone.text)}>{t(`bucket.${bucket}`)}</span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-4">
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-muted">{t('lab.simProgress')}</span>
                          <span className="font-mono text-warn">{q.simProgress === null ? t('lab.progressUnavailable') : `${q.simProgress}%`}</span>
                        </div>
                        <ProgressBar value={q.simProgress} tone="warn" striped label={t('lab.simProgress')} />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-muted">{t('checklist.local')}</span>
                          <span className="font-mono text-faint">{check.total ? `${check.done}/${check.total}` : '-'}</span>
                        </div>
                        <ProgressBar value={check.total ? check.percent : null} label={t('checklist.local')} />
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                      <span className="chip border-line/15 text-muted">{t(`status.${q.status}`)}</span>
                      <span className={cx('chip', q.rewardConfirmation === 'confirmed' ? 'border-ok/30 text-ok' : q.rewardConfirmation === 'delayed' ? 'border-warn/30 text-warn' : 'border-line/15 text-muted')}>
                        {t(`lab.reward.${q.rewardConfirmation}`)}
                      </span>
                      <span className={cx('chip', q.integrationAvailable ? 'border-ok/30 text-ok' : 'border-dashed border-line/20 text-faint')}>
                        {q.integrationAvailable ? t('lab.integration.on') : t('lab.integration.off')}
                      </span>
                      <span className="flex-1" />
                      <button
                        className="btn-quiet !px-2 !py-1 text-[12px]"
                        onClick={async () => {
                          const r = await call('lab:test-notification', q.id)
                          if (r) toast(r.shown ? 'ok' : 'error', r.shown ? t('notif.previewSent') : t(r.muted ? 'notif.previewMuted' : 'notif.previewFailed'))
                        }}
                      >
                        <Icon.Bell size={13} />
                        {t('lab.testNotification')}
                      </button>
                      <button className="btn-quiet !p-1.5" aria-label={t('common.edit')} onClick={() => setEditing(q)}>
                        <Icon.Edit size={14} />
                      </button>
                      <button className="btn-quiet !p-1.5 hover:!text-danger" aria-label={t('common.delete')} onClick={() => call('lab:delete-quest', q.id)}>
                        <Icon.Trash size={14} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>

        <div className="col-span-4 space-y-5 max-[1150px]:col-span-12">
          <Panel title={t('lab.plannerPreview')} icon="Target">
            {recs.length === 0 ? (
              <p className="text-muted">{t('planner.noRecsTitle')}</p>
            ) : (
              <ol className="space-y-2">
                {recs.map((r, i) => (
                  <li key={r.quest.id} className="text-[12.5px]">
                    <span className="mr-2 font-mono text-faint">{i + 1}.</span>
                    <span className="font-medium">{r.quest.title}</span>
                    <span className={cx('block pl-5 text-[11.5px]', FIT_TONE[r.fit])}>{reasonText(t, { code: 'fit', fit: r.fit })}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
          <Panel title={t('lab.log')} icon="Pulse">
            {lab.log.length === 0 ? (
              <p className="text-muted">{t('lab.logEmpty')}</p>
            ) : (
              <ul className="max-h-[320px] space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
                {lab.log.slice(0, 60).map((e, i) => (
                  <li key={i} className="text-muted">
                    <span className="text-warn/70">[{e.simAt.slice(5, 16).replace('T', ' ')}]</span> {e.message}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {editing && <LabQuestEditor quest={editing} simNow={lab.simNow} onClose={() => setEditing(null)} />}
      {confirmReset && (
        <Confirm danger title={t('lab.resetTitle')} body={t('lab.resetBody')} confirmLabel={t('lab.reset')} onClose={() => setConfirmReset(false)} onConfirm={() => call('lab:reset')} />
      )}
    </>
  )
}

function LabQuestEditor({ quest, simNow, onClose }: { quest: LabQuest; simNow: string; onClose: () => void }) {
  const { t, call } = useApp()
  const [q, setQ] = useState(quest)
  const [error, setError] = useState<string | null>(null)
  const expiresIn = q.deadline.expiresAt ? Math.round((Date.parse(q.deadline.expiresAt) - Date.parse(simNow)) / 60_000) : null
  return (
    <Modal
      title={
        <span className="flex items-center gap-2">
          <SimBadge /> {t('lab.editQuest')}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn-primary"
            onClick={async () => {
              const parsed = LabQuestSchema.safeParse(q)
              if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Invalid')
              if (await call('lab:save-quest', parsed.data)) onClose()
            }}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <p className="text-[12.5px] text-danger">{error}</p>}
        <Field label={t('quest.title')}>
          <input className="input" value={q.title} maxLength={160} onChange={(e) => setQ({ ...q, title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('quest.game')}>
            <input className="input" value={q.game} onChange={(e) => setQ({ ...q, game: e.target.value })} />
          </Field>
          <Field label={t('quest.category')}>
            <Select label={t('quest.category')} value={q.category} onChange={(v) => setQ({ ...q, category: v })} options={CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))} />
          </Field>
          <Field label={t('lab.expiresInMinutes')} hint={t('lab.expiresInHint')}>
            <input
              type="number"
              className="input"
              value={expiresIn ?? ''}
              placeholder={t('deadline.none')}
              onChange={(e) =>
                setQ({
                  ...q,
                  deadline:
                    e.target.value === ''
                      ? { expiresAt: null, source: 'unavailable' }
                      : { expiresAt: new Date(Date.parse(simNow) + Math.round(Number(e.target.value)) * 60_000).toISOString(), source: 'manual' }
                })
              }
            />
          </Field>
          <Field label={t('quest.estimate')}>
            <input type="number" min={0} className="input" value={q.estimatedMinutes ?? ''} onChange={(e) => setQ({ ...q, estimatedMinutes: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} />
          </Field>
          <Field label={t('lab.simProgress')} hint={t('lab.simProgressHint')}>
            <input type="number" min={0} max={100} className="input" value={q.simProgress ?? ''} onChange={(e) => setQ({ ...q, simProgress: e.target.value === '' ? null : Math.max(0, Math.min(100, Number(e.target.value))) })} />
          </Field>
          <Field label={t('quest.status')}>
            <Select label={t('quest.status')} value={q.status} onChange={(v) => setQ({ ...q, status: v })} options={(['not-started', 'in-progress', 'awaiting-claim', 'claimed'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))} />
          </Field>
          <Field label={t('lab.rewardConfirmation')}>
            <Select label={t('lab.rewardConfirmation')} value={q.rewardConfirmation} onChange={(v) => setQ({ ...q, rewardConfirmation: v })} options={(['none', 'pending', 'delayed', 'confirmed'] as const).map((s) => ({ value: s, label: t(`lab.reward.${s}`) }))} />
          </Field>
          <Field label={t('quest.priority')}>
            <Select label={t('quest.priority')} value={q.priority} onChange={(v) => setQ({ ...q, priority: v })} options={(['critical', 'high', 'normal', 'low'] as const).map((p) => ({ value: p, label: t(`priority.${p}`) }))} />
          </Field>
        </div>
        <label className="flex items-center gap-2.5">
          <Toggle label={t('lab.integrationAvailable')} checked={q.integrationAvailable} onChange={(v) => setQ({ ...q, integrationAvailable: v })} />
          <span className="text-muted">{t('lab.integrationAvailable')}</span>
        </label>
      </div>
    </Modal>
  )
}
