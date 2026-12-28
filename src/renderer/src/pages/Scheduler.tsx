import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, Play, Pencil, Copy, X, Check, Clock, Bell, CircleCheck, CircleX, Power } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, Toggle, EmptyState } from '../components/ui'
import { describeSchedule, SCHED_TYPES, type SchedJob, type SchedKind, type SchedState, type SchedType } from '@shared/scheduler'
import type { VaultEntryMeta } from '@shared/ipc'

const EMPTY: SchedState = { jobs: [] }
const KINDS: SchedKind[] = ['once', 'daily', 'interval']

interface Draft {
  id?: string
  type: SchedType
  accountId: string
  target: 'channel' | 'user'
  channelId: string
  content: string
  kind: SchedKind
  whenLocal: string // datetime-local value
  time: string
  intervalMin: number
  enabled: boolean
}

function emptyDraft(accountId: string): Draft {
  // no account in the vault: only a reminder can be created
  return { type: accountId ? 'message' : 'reminder', accountId, target: 'channel', channelId: '', content: '', kind: 'once', whenLocal: '', time: '09:00', intervalMin: 60, enabled: true }
}

function toLocalInput(ts: number): string {
  // offset of the target date, not of today (DST)
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60000)
  return d.toISOString().slice(0, 16)
}

export function Scheduler(): ReactNode {
  const { t } = useApp()
  const [accounts, setAccounts] = useState<VaultEntryMeta[]>([])
  const [state, setState] = useState<SchedState>(EMPTY)
  const [draft, setDraft] = useState<Draft | null>(null)

  useEffect(() => {
    void window.api.vault.list().then(setAccounts)
    void window.msgscheduler.getState().then(setState)
    const off = window.msgscheduler.onEvent(setState)
    return off
  }, [])

  const openAdd = (): void => setDraft(emptyDraft(accounts[0]?.id ?? ''))
  const draftFrom = (j: SchedJob, keepId: boolean): Draft => ({
    id: keepId ? j.id : undefined,
    type: j.type ?? 'message',
    accountId: j.accountId || (accounts[0]?.id ?? ''),
    target: j.target === 'user' ? 'user' : 'channel',
    channelId: j.channelId,
    content: j.content,
    kind: j.kind,
    // On a copy, drop the one-time date so it can't fire in the past: the user
    // picks a fresh time (the whole point of duplicating is a new time/target).
    whenLocal: keepId && j.when ? toLocalInput(j.when) : '',
    time: j.time ?? '09:00',
    intervalMin: j.intervalMin ?? 60,
    enabled: j.enabled
  })
  const openEdit = (j: SchedJob): void => setDraft(draftFrom(j, true))
  const openDuplicate = (j: SchedJob): void => setDraft(draftFrom(j, false))

  const save = async (): Promise<void> => {
    if (!draft) return
    const reminder = draft.type === 'reminder'
    const payload: Partial<SchedJob> = {
      id: draft.id,
      type: draft.type,
      accountId: reminder ? '' : draft.accountId,
      target: draft.target,
      channelId: reminder ? '' : draft.channelId.trim(),
      content: draft.content,
      kind: draft.kind,
      enabled: draft.enabled,
      when: draft.kind === 'once' && draft.whenLocal ? new Date(draft.whenLocal).getTime() : null,
      time: draft.kind === 'daily' ? draft.time : null,
      intervalMin: draft.kind === 'interval' ? draft.intervalMin : null
    }
    setState(await window.msgscheduler.save(payload))
    setDraft(null)
  }

  const canSave =
    !!draft &&
    (draft.type === 'reminder' || (!!draft.accountId && /^\d{5,}$/.test(draft.channelId.trim()))) &&
    draft.content.trim().length > 0 &&
    (draft.kind !== 'once' || !!draft.whenLocal) &&
    (draft.kind !== 'daily' || /^\d{2}:\d{2}$/.test(draft.time)) &&
    (draft.kind !== 'interval' || draft.intervalMin > 0)

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">{t('mod.scheduler.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sch.subtitle')}</p>
        </div>
        {!draft && (
          <button className="btn-primary shrink-0" onClick={openAdd}>
            <Plus className="size-4" /> {t('sch.new')}
          </button>
        )}
      </div>

      {draft && (
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <SectionTitle title={draft.id ? t('sch.edit') : t('sch.new')} />
            <button className="btn-ghost grid size-8 place-items-center !px-0" onClick={() => setDraft(null)}>
              <X className="size-4" />
            </button>
          </div>

          <div className="space-y-3">
            <Field label={t('sch.type')} hint={draft.type === 'reminder' ? t('sch.reminderHint') : undefined}>
              <Segmented
                value={draft.type}
                onChange={(v) => setDraft({ ...draft, type: v as SchedType })}
                options={SCHED_TYPES.map((k) => ({ value: k, label: t(`sch.type.${k}`) }))}
              />
            </Field>

            {draft.type === 'message' && accounts.length === 0 && (
              <p className="text-[12px] text-warn">{t('sch.noAccounts')}</p>
            )}

            {draft.type === 'message' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('sch.account')}>
                <select value={draft.accountId} onChange={(e) => setDraft({ ...draft, accountId: e.target.value })} className="input">
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                      {a.username ? ` (@${a.username})` : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('sch.target')}>
                <select
                  value={draft.target}
                  onChange={(e) => setDraft({ ...draft, target: e.target.value as 'channel' | 'user' })}
                  className="input"
                >
                  <option value="channel">{t('sch.target.channel')}</option>
                  <option value="user">{t('sch.target.user')}</option>
                </select>
              </Field>
              <Field
                label={draft.target === 'user' ? t('sch.user') : t('sch.channel')}
                hint={draft.target === 'user' ? t('sch.userHint') : t('sch.channelHint')}
              >
                <input
                  value={draft.channelId}
                  onChange={(e) => setDraft({ ...draft, channelId: e.target.value })}
                  placeholder="123456789012345678"
                  className={cx('input font-mono', draft.channelId && !/^\d{5,}$/.test(draft.channelId.trim()) && 'border-danger/50')}
                />
              </Field>
            </div>
            )}

            <Field label={t(draft.type === 'reminder' ? 'sch.reminderText' : 'sch.content')}>
              <textarea
                value={draft.content}
                onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                rows={3}
                placeholder={t(draft.type === 'reminder' ? 'sch.reminderPlaceholder' : 'sch.contentPlaceholder')}
                className="input resize-y"
              />
            </Field>

            <div className="flex flex-wrap items-end gap-4">
              <Field label={t('sch.kind')}>
                <Segmented
                  value={draft.kind}
                  onChange={(v) => setDraft({ ...draft, kind: v as SchedKind })}
                  options={KINDS.map((k) => ({ value: k, label: t(`sch.kind.${k}`) }))}
                />
              </Field>

              {draft.kind === 'once' && (
                <Field label={t('sch.datetime')}>
                  <input type="datetime-local" value={draft.whenLocal} onChange={(e) => setDraft({ ...draft, whenLocal: e.target.value })} className="input" />
                </Field>
              )}
              {draft.kind === 'daily' && (
                <Field label={t('sch.atTime')}>
                  <input type="time" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} className="input" />
                </Field>
              )}
              {draft.kind === 'interval' && (
                <Field label={t('sch.everyMin')}>
                  <input
                    type="number"
                    min={1}
                    value={draft.intervalMin}
                    onChange={(e) => setDraft({ ...draft, intervalMin: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                    className="input w-28"
                  />
                </Field>
              )}

              <label className="flex items-center gap-2 pb-2 text-[12.5px] text-muted">
                <Toggle on={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} /> {t('sch.enabled')}
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-line/10 pt-3">
              <button className="btn-quiet" onClick={() => setDraft(null)}>
                {t('sch.cancel')}
              </button>
              <button className="btn-primary" disabled={!canSave} onClick={save}>
                <Check className="size-4" /> {t('sch.save')}
              </button>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <SectionTitle title={t('sch.jobs')} hint={t('sch.runningHint')} />
        {state.jobs.length === 0 ? (
          <EmptyState icon={<Clock className="size-6" />} text={t('sch.empty')} />
        ) : (
          <div className="space-y-2">
            {state.jobs.map((j) => (
              <JobRow key={j.id} job={j} onEdit={() => openEdit(j)} onDuplicate={() => openDuplicate(j)} />
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

function JobRow({ job, onEdit, onDuplicate }: { job: SchedJob; onEdit: () => void; onDuplicate: () => void }): ReactNode {
  const { t } = useApp()
  const [busy, setBusy] = useState(false)
  const reminder = job.type === 'reminder'

  const toggle = async (): Promise<void> => {
    await window.msgscheduler.toggle(job.id)
  }
  const remove = async (): Promise<void> => {
    await window.msgscheduler.remove(job.id)
  }
  const runNow = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.msgscheduler.runNow(job.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cx('rounded-lg border px-3 py-2.5', job.enabled ? 'border-line/12 bg-raised/30' : 'border-line/10 bg-raised/15 opacity-70')}>
      <div className="flex items-start gap-3">
        <button
          onClick={toggle}
          title={job.enabled ? t('sch.pause') : t('sch.resume')}
          className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border', job.enabled ? 'border-ok/30 bg-ok/10 text-ok' : 'border-line/20 bg-white/5 text-faint')}
        >
          <Power className="size-4" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] text-ink">{job.content || '-'}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-faint">
            {reminder ? (
              <span className="chip border-line/15 bg-white/5">
                <Bell className="size-3" /> {t('sch.type.reminder')}
              </span>
            ) : (
              <>
                <span className="chip border-line/15 bg-white/5">{job.accountLabel}</span>
                <span>#{job.channelId}</span>
              </>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" /> {t(`sch.kind.${job.kind}`)} · {describeSchedule(job)}
            </span>
            {job.enabled && job.nextRun && <span>{t('sch.next', { d: new Date(job.nextRun).toLocaleString() })}</span>}
            {job.lastStatus === 'ok' && (
              <span className="inline-flex items-center gap-1 text-ok">
                <CircleCheck className="size-3" /> {t(reminder ? 'sch.shownN' : 'sch.sentN', { n: job.runs })}
              </span>
            )}
            {job.lastStatus === 'error' && (
              <span className="inline-flex items-center gap-1 text-danger" title={job.lastError === 'module-en-sourdine' ? t('nt.mutedReminder') : (job.lastError ?? '')}>
                <CircleX className="size-3" /> {job.lastError === 'module-en-sourdine' ? t('nt.mutedReminder') : job.lastError}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button className="btn-ghost grid size-7 place-items-center !px-0" onClick={runNow} disabled={busy} title={t(reminder ? 'sch.showNow' : 'sch.runNow')}>
            <Play className="size-3.5" />
          </button>
          <button className="btn-ghost grid size-7 place-items-center !px-0" onClick={onEdit} title={t('sch.edit')}>
            <Pencil className="size-3.5" />
          </button>
          <button className="btn-ghost grid size-7 place-items-center !px-0" onClick={onDuplicate} title={t('sch.duplicate')}>
            <Copy className="size-3.5" />
          </button>
          <button className="btn-ghost grid size-7 place-items-center !px-0 text-danger" onClick={remove} title={t('sch.remove')}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-faint">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  )
}
