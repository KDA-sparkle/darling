import { useState } from 'react'
import { checklistProgress, remainingEffortMinutes, requirementsText, urgencyBucket } from '@tracker-shared/quests'
import type { Quest } from '@tracker-shared/schemas'
import { useApp } from '../lib/store'
import { CATEGORY_ICON, PRIORITY_TONE, REWARD_ICON, STATUS_TONE } from '../lib/labels'
import { Icon } from './Icons'
import { Confirm, CountdownChip, EstimateBadge, ProgressBar, ProvenanceBadge, Tip, cx } from './ui'

export function QuestCard({ quest: q }: { quest: Quest }) {
  const { t, call, toast, now, timeZone, state, editQuest } = useApp()
  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const bucket = urgencyBucket(q, now, timeZone, state.settings.soonThresholdHours)
  const check = checklistProgress(q)
  const remaining = remainingEffortMinutes(q)
  const Cat = CATEGORY_ICON[q.category]
  const Rew = REWARD_ICON[q.reward.type]
  const shortcut = q.launchShortcutId ? state.settings.launchShortcuts.find((s) => s.id === q.launchShortcutId) : undefined
  const save = (patch: Partial<Quest>) => call('quest:save', { ...q, ...patch })

  return (
    <article
      className={cx(
        'panel group flex flex-col p-4 transition hover:border-line/[0.12]',
        bucket === 'soon' && 'edge',
        (bucket === 'expired' || q.status === 'claimed') && 'opacity-70'
      )}
      aria-label={q.title}
    >
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line/[0.07] bg-raised text-accent">
          <Cat size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate font-display text-[15px] font-semibold">{q.title}</h3>
            {q.planningPaused && (
              <Tip text={t('quest.planningPausedHint')}>
                <Icon.Pause size={13} tabIndex={0} className="text-faint" aria-label={t('quest.planningPaused')} />
              </Tip>
            )}
          </div>
          <p className="truncate text-[12.5px] text-muted">
            {[q.game, q.partner].filter(Boolean).join(' · ') || t('quest.noGame')} · {t(`category.${q.category}`)}
          </p>
        </div>
        <button
          className={cx('btn-quiet !p-1.5', q.favorite && '!text-accent')}
          aria-pressed={q.favorite}
          aria-label={t('quest.favorite')}
          title={t('quest.favorite')}
          onClick={() => save({ favorite: !q.favorite })}
        >
          <Icon.Heart filled={q.favorite} size={16} className={q.favorite ? 'animate-heartbeat' : undefined} />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <CountdownChip expiresAt={q.deadline.expiresAt} bucket={bucket} now={now} />
        {q.deadline.expiresAt && <ProvenanceBadge source={q.deadline.source} compact />}
        <span className={cx('chip', STATUS_TONE[q.status])}>{t(`status.${q.status}`)}</span>
        {q.priority !== 'normal' && <span className={cx('chip', PRIORITY_TONE[q.priority])}>{t(`priority.${q.priority}`)}</span>}
        <EstimateBadge minutes={remaining} />
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <div className="mb-1 flex items-center justify-between text-[11.5px]">
            <span className="text-muted">{t('progress.actual')}</span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-info">{q.actualProgress.percent === null ? '-' : `${q.actualProgress.percent}%`}</span>
              <ProvenanceBadge source={q.actualProgress.source} compact />
            </span>
          </div>
          <ProgressBar value={q.actualProgress.percent} tone="info" label={t('progress.actual')} />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-[11.5px]">
            <span className="text-muted">{t('checklist.local')}</span>
            <span className="font-mono text-faint">{check.total ? `${check.done}/${check.total}` : '-'}</span>
          </div>
          <ProgressBar value={check.total ? check.percent : null} label={t('checklist.local')} />
        </div>
      </div>

      {q.reward.name && (
        <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-line/[0.06] bg-bg/40 px-2.5 py-2">
          {q.reward.imageDataUrl ? <img src={q.reward.imageDataUrl} alt="" className="h-7 w-7 rounded-md object-cover" /> : <Rew size={16} className="text-accent" />}
          <span className="min-w-0 flex-1 truncate text-[12.5px]">{q.reward.name}</span>
          <span className="text-[11px] text-faint">{t(`rewardType.${q.reward.type}`)}</span>
        </div>
      )}

      {q.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {q.tags.map((tag) => (
            <span key={tag} className="text-[11.5px] text-faint">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="mt-4 space-y-3 border-t border-line/[0.06] pt-3">
          {q.requirements && <p className="whitespace-pre-wrap text-[12.5px] text-muted">{q.requirements}</p>}
          {q.objectives.length > 0 && (
            <ul className="space-y-1">
              {q.objectives.map((o) => (
                <li key={o.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
                    <input
                      type="checkbox"
                      checked={o.done}
                      className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                      onChange={(e) => save({ objectives: q.objectives.map((x) => (x.id === o.id ? { ...x, done: e.target.checked } : x)) })}
                    />
                    <span className={cx(o.done && 'text-faint line-through')}>{o.text}</span>
                    {o.estimateMinutes !== null && <span className="ml-auto font-mono text-[11px] text-faint">~{o.estimateMinutes}m</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {q.notes && <p className="whitespace-pre-wrap rounded-lg bg-bg/40 p-2.5 text-[12px] text-muted">{q.notes}</p>}
        </div>
      )}

      <div className="mt-auto flex items-center gap-0.5 pt-4">
        <button className="btn-quiet !px-2 !py-1 text-[12px]" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? <Icon.ChevronUp size={14} /> : <Icon.ChevronDown size={14} />}
          {open ? t('common.less') : t('common.details')}
        </button>
        <div className="flex-1" />
        {q.status === 'not-started' && (
          <Tip text={t('quest.markInProgress')}>
            <button className="btn-quiet !p-1.5" aria-label={t('quest.markInProgress')} onClick={() => save({ status: 'in-progress' })}>
              <Icon.Play size={15} />
            </button>
          </Tip>
        )}
        {q.status === 'in-progress' && (
          <Tip text={t('quest.markAwaiting')}>
            <button className="btn-quiet !p-1.5" aria-label={t('quest.markAwaiting')} onClick={() => save({ status: 'awaiting-claim' })}>
              <Icon.Check size={15} />
            </button>
          </Tip>
        )}
        {q.status === 'awaiting-claim' && (
          <Tip text={t('quest.markClaimed')}>
            <button className="btn-quiet !p-1.5 !text-ok" aria-label={t('quest.markClaimed')} onClick={() => save({ status: 'claimed', reward: { ...q.reward, claim: { value: 'claimed', source: 'manual' } } })}>
              <Icon.Gem size={15} />
            </button>
          </Tip>
        )}
        <Tip text={q.planningPaused ? t('quest.resumePlanning') : t('quest.pausePlanning')}>
          <button className="btn-quiet !p-1.5" aria-label={q.planningPaused ? t('quest.resumePlanning') : t('quest.pausePlanning')} onClick={() => save({ planningPaused: !q.planningPaused })}>
            {q.planningPaused ? <Icon.Play size={15} /> : <Icon.Pause size={15} />}
          </button>
        </Tip>
        {shortcut && (
          <Tip text={t('shortcut.launch', { name: shortcut.name })}>
            <button
              className="btn-quiet !p-1.5"
              aria-label={t('shortcut.launch', { name: shortcut.name })}
              onClick={async () => {
                const r = await call('shortcut:launch', shortcut.id)
                if (r && !r.ok) toast('error', r.error ?? t('shortcut.failed'))
              }}
            >
              <Icon.Rocket size={15} />
            </button>
          </Tip>
        )}
        <Tip text={t('quest.copyRequirements')}>
          <button
            className="btn-quiet !p-1.5"
            aria-label={t('quest.copyRequirements')}
            onClick={async () => {
              if (await call('clipboard:write', requirementsText(q))) toast('ok', t('common.copied'))
            }}
          >
            <Icon.Copy size={15} />
          </button>
        </Tip>
        {q.officialUrl && (
          <Tip text={t('quest.openOfficial')}>
            <button className="btn-quiet !p-1.5" aria-label={t('quest.openOfficial')} onClick={() => call('external:open', q.officialUrl!)}>
              <Icon.External size={15} />
            </button>
          </Tip>
        )}
        <Tip text={t('common.edit')}>
          <button className="btn-quiet !p-1.5" data-action="edit" aria-label={t('common.edit')} onClick={() => editQuest(q.id)}>
            <Icon.Edit size={15} />
          </button>
        </Tip>
        <Tip text={t('common.delete')}>
          <button className="btn-quiet !p-1.5 hover:!text-danger" aria-label={t('common.delete')} onClick={() => setConfirmDelete(true)}>
            <Icon.Trash size={15} />
          </button>
        </Tip>
      </div>
      {confirmDelete && (
        <Confirm
          danger
          title={t('quest.deleteTitle')}
          body={t('quest.deleteBody', { title: q.title })}
          confirmLabel={t('common.delete')}
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            if (await call('quest:delete', q.id)) toast('ok', t('quest.deleted'))
          }}
        />
      )}
    </article>
  )
}
