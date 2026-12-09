import { useMemo, useState } from 'react'
import { blankQuest, newId, questFromTemplate } from '@tracker-shared/defaults'
import { QuestSchema, type Objective, type Quest, type QuestTemplate } from '@tracker-shared/schemas'
import { moveItem } from '@tracker-shared/planner'
import { toWallTime, zonedWallTimeToUtc } from '@tracker-shared/time'
import { useApp } from '../lib/store'
import { CATEGORY_ICON, CATEGORIES, PRIORITIES, REWARD_TYPES } from '../lib/labels'
import { Icon } from './Icons'
import { Field, Modal, ProvenanceBadge, Select, Tip, Toggle, cx } from './ui'

type Tab = 'details' | 'progress' | 'reward' | 'reminders'

export function QuestEditorHost() {
  const { editing, closeEditor, state, now } = useApp()
  const existing = editing?.id ? state.quests.find((q) => q.id === editing.id) : undefined
  // Snapshot the initial quest ONCE per edit session. Recomputing it on every
  // render (state/now refresh every few seconds) would hand <QuestEditor> a new
  // blankQuest() id, change its key, remount it, and reset the active tab +
  // wipe the draft mid-edit. Depend only on the editor target, not on refreshes.
  const initial = useMemo(
    () => existing ?? blankQuest(now, state.settings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, existing?.id]
  )
  if (!editing) return null
  return <QuestEditor key={initial.id} initial={initial} isNew={!existing} onClose={closeEditor} />
}

function QuestEditor({ initial, isNew, onClose }: { initial: Quest; isNew: boolean; onClose: () => void }) {
  const { t, call, toast, state, timeZone, now } = useApp()
  const [q, setQ] = useState<Quest>(initial)
  const [tab, setTab] = useState<Tab>('details')
  const [errors, setErrors] = useState<string[]>([])
  const [tagDraft, setTagDraft] = useState('')
  const [objDraft, setObjDraft] = useState('')
  const [reminderDraft, setReminderDraft] = useState('')
  const set = <K extends keyof Quest>(k: K, v: Quest[K]) => setQ((x) => ({ ...x, [k]: v }))
  const setReward = <K extends keyof Quest['reward']>(k: K, v: Quest['reward'][K]) =>
    setQ((x) => ({ ...x, reward: { ...x.reward, [k]: v } }))

  const applyTemplate = (tpl: QuestTemplate) => {
    const fromTpl = questFromTemplate(tpl, now, state.settings)
    setQ((x) => ({ ...fromTpl, id: x.id, title: x.title || fromTpl.title, game: x.game }))
  }

  const save = async () => {
    const candidate: Quest = { ...q, title: q.title.trim(), tags: q.tags.map((x) => x.trim()).filter(Boolean) }
    const parsed = QuestSchema.safeParse(candidate)
    if (!parsed.success) {
      setErrors(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'quest'}: ${i.message}`))
      return
    }
    const res = await call('quest:save', parsed.data)
    if (res) {
      toast('ok', isNew ? t('quest.created') : t('quest.saved'))
      onClose()
    }
  }

  const saveAsTemplate = async () => {
    const name = q.title.trim() || t('quest.untitled')
    const res = await call('template:save', {
      id: newId(),
      name: name.slice(0, 80),
      category: q.category,
      requirements: q.requirements,
      rewardType: q.reward.type,
      estimatedMinutes: q.estimatedMinutes,
      objectives: q.objectives.map((o) => o.text),
      builtIn: false
    })
    if (res) toast('ok', t('template.saved', { name }))
  }

  const updateObjective = (id: string, patch: Partial<Objective>) =>
    set('objectives', q.objectives.map((o) => (o.id === id ? { ...o, ...patch } : o)))

  const tabs: { id: Tab; label: string }[] = [
    { id: 'details', label: t('editor.tab.details') },
    { id: 'progress', label: t('editor.tab.progress') },
    { id: 'reward', label: t('editor.tab.reward') },
    { id: 'reminders', label: t('editor.tab.reminders') }
  ]

  const deadlineWall = q.deadline.expiresAt ? toWallTime(new Date(q.deadline.expiresAt), timeZone) : ''
  const shortcuts = state.settings.launchShortcuts
  const templates = useMemo(() => state.templates, [state.templates])

  return (
    <Modal
      wide
      title={isNew ? t('quest.new') : t('quest.edit')}
      onClose={onClose}
      footer={
        <>
          <button className="btn-quiet mr-auto" onClick={saveAsTemplate}>
            <Icon.Copy size={15} />
            {t('template.saveAs')}
          </button>
          <button className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn-primary" onClick={save}>
            <Icon.Check size={16} />
            {t('common.save')}
          </button>
        </>
      }
    >
      <div role="tablist" className="mb-5 flex gap-1 rounded-lg border border-line/[0.07] bg-bg/50 p-1">
        {tabs.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={cx('flex-1 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition', tab === x.id ? 'bg-accent/15 text-ink' : 'text-muted hover:text-ink')}
          >
            {x.label}
          </button>
        ))}
      </div>

      {errors.length > 0 && (
        <div role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-[12.5px] text-danger">
          <p className="font-semibold">{t('editor.invalid')}</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'details' && (
        <div className="space-y-4">
          {isNew && (
            <div>
              <span className="label mb-2 block">{t('template.start')}</span>
              <div className="flex flex-wrap gap-2">
                {templates.map((tpl) => {
                  const I = CATEGORY_ICON[tpl.category]
                  return (
                    <button key={tpl.id} className="btn-ghost !py-1.5" onClick={() => applyTemplate(tpl)}>
                      <I size={15} className="text-accent" />
                      {tpl.builtIn ? t(`category.${tpl.category}`) : tpl.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('quest.title')} className="col-span-2">
              <input className="input" value={q.title} maxLength={160} onChange={(e) => set('title', e.target.value)} placeholder={t('quest.titlePlaceholder')} />
            </Field>
            <Field label={t('quest.game')}>
              <input className="input" value={q.game} maxLength={120} onChange={(e) => set('game', e.target.value)} />
            </Field>
            <Field label={t('quest.partner')}>
              <input className="input" value={q.partner} maxLength={120} onChange={(e) => set('partner', e.target.value)} />
            </Field>
            <Field label={t('quest.category')}>
              <Select label={t('quest.category')} value={q.category} onChange={(v) => set('category', v)} options={CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))} />
            </Field>
            <Field label={t('quest.priority')}>
              <Select label={t('quest.priority')} value={q.priority} onChange={(v) => set('priority', v)} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} />
            </Field>
            <Field label={t('quest.officialUrl')} hint={t('quest.officialUrlHint')} className="col-span-2">
              <input
                className="input"
                value={q.officialUrl ?? ''}
                placeholder="https://discord.com/quests/…"
                onChange={(e) => set('officialUrl', e.target.value.trim() || null)}
              />
            </Field>
            <Field label={t('quest.requirements')} className="col-span-2">
              <textarea className="input min-h-[84px]" value={q.requirements} maxLength={4000} onChange={(e) => set('requirements', e.target.value)} />
            </Field>
          </div>

          <div className="panel-raised p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="label">{t('quest.deadline')}</span>
              <ProvenanceBadge source={q.deadline.source} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Toggle
                label={t('deadline.known')}
                checked={q.deadline.expiresAt !== null}
                onChange={(on) =>
                  set(
                    'deadline',
                    on
                      ? { expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString(), source: 'manual' }
                      : { expiresAt: null, source: 'unavailable' }
                  )
                }
              />
              <span className="text-muted">{t('deadline.known')}</span>
              {q.deadline.expiresAt !== null && (
                <input
                  type="datetime-local"
                  className="input !w-auto"
                  aria-label={t('quest.deadline')}
                  value={deadlineWall}
                  onChange={(e) => {
                    if (!e.target.value) return
                    set('deadline', { expiresAt: zonedWallTimeToUtc(e.target.value, timeZone).toISOString(), source: 'manual' })
                  }}
                />
              )}
              <span className="font-mono text-[11px] text-faint">{timeZone}</span>
            </div>
            <p className="mt-2 text-[11.5px] text-faint">{t('deadline.manualNote')}</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label={t('quest.tags')}>
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line/10 bg-bg/60 p-1.5">
                {q.tags.map((tag) => (
                  <span key={tag} className="chip border-accent/25 bg-accent/10 text-ink">
                    #{tag}
                    <button aria-label={t('common.remove')} onClick={() => set('tags', q.tags.filter((x) => x !== tag))} className="text-faint hover:text-ink">
                      <Icon.X size={11} />
                    </button>
                  </span>
                ))}
                <input
                  className="min-w-[80px] flex-1 bg-transparent px-1.5 py-1 outline-none placeholder:text-faint"
                  value={tagDraft}
                  placeholder={t('quest.tagsPlaceholder')}
                  maxLength={32}
                  onChange={(e) => setTagDraft(e.target.value.replace(/[,#\s]/g, ''))}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ',') && tagDraft) {
                      e.preventDefault()
                      if (!q.tags.includes(tagDraft) && q.tags.length < 20) set('tags', [...q.tags, tagDraft])
                      setTagDraft('')
                    }
                  }}
                />
              </div>
            </Field>
            <div className="flex items-end gap-6 pb-2">
              <label className="flex items-center gap-2.5">
                <Toggle label={t('quest.favorite')} checked={q.favorite} onChange={(v) => set('favorite', v)} />
                <span className="text-muted">{t('quest.favorite')}</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {tab === 'progress' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('quest.status')} hint={t('quest.statusHint')}>
              <Select
                label={t('quest.status')}
                value={q.status}
                onChange={(v) => set('status', v)}
                options={(['not-started', 'in-progress', 'awaiting-claim', 'claimed'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))}
              />
            </Field>
            <Field label={t('quest.estimate')} hint={t('est.hint')}>
              <input
                type="number"
                min={0}
                max={10000}
                className="input"
                value={q.estimatedMinutes ?? ''}
                placeholder={t('est.unknown')}
                onChange={(e) => set('estimatedMinutes', e.target.value === '' ? null : Math.max(0, Math.min(10000, Math.round(Number(e.target.value)))))}
              />
            </Field>
          </div>

          <div className="panel-raised p-4">
            <div className="mb-1 flex items-center justify-between">
              <span className="label">{t('progress.actual')}</span>
              <ProvenanceBadge source={q.actualProgress.source} />
            </div>
            <p className="mb-3 text-[12px] text-faint">{t('progress.actualHint')}</p>
            <div className="flex items-center gap-3">
              <Toggle
                label={t('progress.record')}
                checked={q.actualProgress.source !== 'unavailable'}
                onChange={(on) =>
                  set(
                    'actualProgress',
                    on
                      ? { source: 'manual', percent: 0, note: q.actualProgress.note, recordedAt: new Date().toISOString() }
                      : { source: 'unavailable', percent: null, note: '', recordedAt: null }
                  )
                }
              />
              <span className="text-muted">{t('progress.record')}</span>
            </div>
            {q.actualProgress.percent !== null && (
              <div className="mt-3 grid grid-cols-[1fr_auto] items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label={t('progress.actual')}
                  value={q.actualProgress.percent}
                  onChange={(e) =>
                    set('actualProgress', { ...q.actualProgress, source: 'manual', percent: Number(e.target.value), recordedAt: new Date().toISOString() })
                  }
                  className="accent-[rgb(var(--info))]"
                />
                <span className="w-12 text-right font-mono text-info">{q.actualProgress.percent}%</span>
                <input
                  className="input col-span-2"
                  placeholder={t('progress.notePlaceholder')}
                  maxLength={300}
                  value={q.actualProgress.note}
                  onChange={(e) => set('actualProgress', { ...q.actualProgress, note: e.target.value })}
                />
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="label">{t('checklist.title')}</span>
              <span className="text-[11.5px] text-faint">{t('checklist.localOnly')}</span>
            </div>
            <ul className="space-y-1.5">
              {q.objectives.map((o, i) => (
                <li key={o.id} className="flex items-center gap-2 rounded-lg border border-line/[0.07] bg-bg/40 px-2.5 py-1.5">
                  <input type="checkbox" checked={o.done} aria-label={o.text} onChange={(e) => updateObjective(o.id, { done: e.target.checked })} className="h-4 w-4 accent-[rgb(var(--accent))]" />
                  <input className="flex-1 bg-transparent outline-none" value={o.text} maxLength={300} onChange={(e) => updateObjective(o.id, { text: e.target.value })} aria-label={t('checklist.objective')} />
                  <Tip text={t('checklist.estimateHint')}>
                    <input
                      type="number"
                      min={0}
                      className="w-16 rounded border border-line/10 bg-transparent px-1.5 py-0.5 text-right font-mono text-[12px]"
                      placeholder="min"
                      aria-label={t('checklist.estimateHint')}
                      value={o.estimateMinutes ?? ''}
                      onChange={(e) => updateObjective(o.id, { estimateMinutes: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })}
                    />
                  </Tip>
                  <button className="btn-quiet !p-1" disabled={i === 0} aria-label={t('common.moveUp')} onClick={() => set('objectives', moveItem(q.objectives, i, i - 1))}>
                    <Icon.ChevronUp size={14} />
                  </button>
                  <button className="btn-quiet !p-1" disabled={i === q.objectives.length - 1} aria-label={t('common.moveDown')} onClick={() => set('objectives', moveItem(q.objectives, i, i + 1))}>
                    <Icon.ChevronDown size={14} />
                  </button>
                  <button className="btn-quiet !p-1 hover:!text-danger" aria-label={t('common.remove')} onClick={() => set('objectives', q.objectives.filter((x) => x.id !== o.id))}>
                    <Icon.X size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!objDraft.trim() || q.objectives.length >= 50) return
                set('objectives', [...q.objectives, { id: newId(), text: objDraft.trim(), done: false, estimateMinutes: null }])
                setObjDraft('')
              }}
            >
              <input className="input" value={objDraft} maxLength={300} placeholder={t('checklist.addPlaceholder')} onChange={(e) => setObjDraft(e.target.value)} />
              <button className="btn-ghost" type="submit">
                <Icon.Plus size={15} />
                {t('common.add')}
              </button>
            </form>
          </div>

          <label className="flex items-center gap-2.5">
            <Toggle label={t('quest.planningPaused')} checked={q.planningPaused} onChange={(v) => set('planningPaused', v)} />
            <span className="text-muted">{t('quest.planningPaused')}</span>
          </label>
        </div>
      )}

      {tab === 'reward' && (
        <div className="grid grid-cols-[160px_1fr] gap-5">
          <div>
            <div className="grid aspect-square place-items-center overflow-hidden rounded-xl border border-dashed border-line/15 bg-bg/50">
              {q.reward.imageDataUrl ? <img src={q.reward.imageDataUrl} alt={q.reward.name} className="h-full w-full object-cover" /> : <Icon.Image size={30} className="text-faint" />}
            </div>
            <div className="mt-2 flex gap-1.5">
              <button
                className="btn-ghost flex-1 !px-2 !py-1.5 text-[12px]"
                onClick={async () => {
                  const r = await call('image:pick')
                  if (r?.error) toast('error', r.error)
                  if (r?.dataUrl) setReward('imageDataUrl', r.dataUrl)
                }}
              >
                {t('reward.pickImage')}
              </button>
              {q.reward.imageDataUrl && (
                <button className="btn-quiet !px-2" aria-label={t('common.remove')} onClick={() => setReward('imageDataUrl', null)}>
                  <Icon.Trash size={14} />
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-faint">{t('reward.imageHint')}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('reward.name')}>
              <input className="input" value={q.reward.name} maxLength={120} onChange={(e) => setReward('name', e.target.value)} />
            </Field>
            <Field label={t('reward.type')}>
              <Select label={t('reward.type')} value={q.reward.type} onChange={(v) => setReward('type', v)} options={REWARD_TYPES.map((r) => ({ value: r, label: t(`rewardType.${r}`) }))} />
            </Field>
            <Field label={t('reward.description')} className="col-span-2">
              <textarea className="input min-h-[60px]" value={q.reward.description} maxLength={1000} onChange={(e) => setReward('description', e.target.value)} />
            </Field>
            <Field label={t('reward.availability')} hint={t('reward.availabilityHint')}>
              <Select
                label={t('reward.availability')}
                value={q.reward.availability}
                onChange={(v) => setReward('availability', v)}
                options={[
                  { value: 'unconfirmed', label: t('reward.availability.unconfirmed') },
                  { value: 'confirmed-by-user', label: t('reward.availability.confirmed-by-user') }
                ]}
              />
            </Field>
            <Field label={t('reward.claim')}>
              <Select
                label={t('reward.claim')}
                value={q.reward.claim.value}
                onChange={(v) => setReward('claim', { value: v, source: v === 'unknown' ? 'unavailable' : 'manual' })}
                options={(['unknown', 'not-claimed', 'claimed'] as const).map((c) => ({ value: c, label: t(`claim.${c}`) }))}
              />
            </Field>
            <Field label={t('reward.conditions')} className="col-span-2">
              <input className="input" value={q.reward.availabilityConditions} maxLength={1000} onChange={(e) => setReward('availabilityConditions', e.target.value)} placeholder={t('reward.conditionsPlaceholder')} />
            </Field>
            <Field label={t('reward.instructions')} className="col-span-2">
              <textarea className="input min-h-[60px]" value={q.reward.claimInstructions} maxLength={2000} onChange={(e) => setReward('claimInstructions', e.target.value)} placeholder={t('reward.instructionsPlaceholder')} />
            </Field>
            <Field label={t('reward.officialUrl')} className="col-span-2">
              <input className="input" value={q.reward.officialUrl ?? ''} placeholder="https://" onChange={(e) => setReward('officialUrl', e.target.value.trim() || null)} />
            </Field>
          </div>
        </div>
      )}

      {tab === 'reminders' && (
        <div className="space-y-5">
          <div className="panel-raised space-y-3 p-4">
            <label className="flex items-center gap-2.5">
              <Toggle label={t('reminders.enabledForQuest')} checked={q.notificationsEnabled} onChange={(v) => set('notificationsEnabled', v)} />
              <span>{t('reminders.enabledForQuest')}</span>
            </label>
            {q.deadline.expiresAt === null && <p className="text-[12px] text-warn">{t('reminders.needsDeadline')}</p>}
            <div>
              <span className="label mb-1.5 block">{t('reminders.defaults')}</span>
              <div className="flex flex-wrap gap-1.5">
                {state.settings.notifications.defaultReminderMinutes.map((m) => (
                  <span key={m} className="chip border-line/15 text-muted">
                    {t('reminders.before', { v: fmtOffset(m) })}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <span className="label mb-1.5 block">{t('reminders.custom')}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {q.customReminderMinutes.map((m) => (
                  <span key={m} className="chip border-accent/30 bg-accent/10">
                    {t('reminders.before', { v: fmtOffset(m) })}
                    <button aria-label={t('common.remove')} onClick={() => set('customReminderMinutes', q.customReminderMinutes.filter((x) => x !== m))}>
                      <Icon.X size={11} />
                    </button>
                  </span>
                ))}
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const mins = Math.round(Number(reminderDraft) * 60)
                    if (mins >= 1 && mins <= 43200 && !q.customReminderMinutes.includes(mins) && q.customReminderMinutes.length < 5) {
                      set('customReminderMinutes', [...q.customReminderMinutes, mins].sort((a, b) => b - a))
                    }
                    setReminderDraft('')
                  }}
                >
                  <input type="number" step="0.25" min="0.25" className="input !w-24 !py-1" placeholder={t('reminders.hours')} value={reminderDraft} onChange={(e) => setReminderDraft(e.target.value)} aria-label={t('reminders.hours')} />
                  <button className="btn-ghost !py-1" type="submit">
                    {t('common.add')}
                  </button>
                </form>
              </div>
            </div>
          </div>

          <Field label={t('shortcut.forQuest')} hint={shortcuts.length ? t('shortcut.forQuestHint') : t('shortcut.noneConfigured')}>
            <Select
              label={t('shortcut.forQuest')}
              value={q.launchShortcutId ?? ''}
              onChange={(v) => set('launchShortcutId', v || null)}
              options={[{ value: '', label: t('shortcut.none') }, ...shortcuts.map((s) => ({ value: s.id, label: s.name }))]}
            />
          </Field>

          <Field label={t('quest.notes')}>
            <textarea className="input min-h-[140px]" value={q.notes} maxLength={10000} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  )
}

export function fmtOffset(m: number): string {
  if (m % 1440 === 0) return `${m / 1440}d`
  if (m % 60 === 0) return `${m / 60}h`
  if (m > 60) return `${Math.floor(m / 60)}h ${m % 60}m`
  return `${m}m`
}

