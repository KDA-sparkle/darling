import { useState } from 'react'
import { isActive, urgencyBucket } from '@tracker-shared/quests'
import type { RewardType } from '@tracker-shared/schemas'
import { Icon } from '../components/Icons'
import { CountdownChip, EmptyState, PageHeader, ProvenanceBadge, Select, Tip, cx } from '../components/ui'
import { REWARD_ICON, REWARD_TYPES } from '../lib/labels'
import { useApp } from '../lib/store'

export function Rewards() {
  const { state, t, now, timeZone, call, editQuest } = useApp()
  const [type, setType] = useState<RewardType | 'all'>('all')
  const items = state.quests
    .filter((q) => isActive(q) && (q.reward.name.trim() || q.reward.description.trim()))
    .filter((q) => type === 'all' || q.reward.type === type)

  return (
    <>
      <PageHeader
        title={t('nav.rewards')}
        subtitle={t('rewards.subtitle')}
        actions={
          <Select
            className="!w-auto"
            label={t('reward.type')}
            value={type}
            onChange={setType}
            options={[{ value: 'all', label: t('rewards.allTypes') }, ...REWARD_TYPES.map((r) => ({ value: r, label: t(`rewardType.${r}`) }))]}
          />
        }
      />
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-info/20 bg-info/[0.05] px-4 py-3 text-[12.5px] text-muted">
        <Icon.Info size={16} className="mt-0.5 shrink-0 text-info" />
        {t('rewards.notice')}
      </div>

      {items.length === 0 ? (
        <div className="panel">
          <EmptyState icon="Gem" title={t('rewards.emptyTitle')} body={t('rewards.emptyBody')} action={<button className="btn-primary" onClick={() => editQuest(null)}>{t('quest.new')}</button>} />
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-4 max-[1250px]:grid-cols-2 max-[800px]:grid-cols-1">
          {items.map((q) => {
            const r = q.reward
            const I = REWARD_ICON[r.type]
            const confirmed = r.availability === 'confirmed-by-user'
            return (
              <article key={q.id} className="panel flex flex-col overflow-hidden" aria-label={r.name || q.title}>
                <div className="relative grid h-36 place-items-center overflow-hidden border-b border-line/[0.06] bg-gradient-to-br from-accent/[0.18] via-raised to-bg">
                  {r.imageDataUrl ? (
                    <img src={r.imageDataUrl} alt={r.name} className="h-full w-full object-cover" />
                  ) : (
                    <>
                      <div className="absolute h-28 w-28 rounded-full bg-accent/20 blur-2xl" />
                      <I size={44} className="relative text-accent" />
                    </>
                  )}
                  <span className="absolute left-3 top-3 chip border-line/15 bg-bg/70 text-muted backdrop-blur">{t(`rewardType.${r.type}`)}</span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <h3 className="font-display text-[15px] font-semibold">{r.name || t('rewards.unnamed')}</h3>
                  <button className="mt-0.5 truncate text-left text-[12.5px] text-muted hover:text-accent" onClick={() => editQuest(q.id)}>
                    {t('rewards.from', { title: q.title })}
                  </button>
                  {r.description && <p className="mt-2 line-clamp-3 text-[12.5px] text-muted">{r.description}</p>}

                  <dl className="mt-3 space-y-2 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-faint">{t('reward.availability')}</dt>
                      <dd>
                        <Tip text={confirmed ? t('reward.availability.confirmedHint') : t('reward.availability.unconfirmedHint')}>
                          <span tabIndex={0} className={cx('chip', confirmed ? 'border-info/30 bg-info/10 text-info' : 'border-dashed border-warn/30 text-warn')}>
                            {t(`reward.availability.${r.availability}`)}
                          </span>
                        </Tip>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-faint">{t('reward.claim')}</dt>
                      <dd className="flex items-center gap-1.5">
                        <span className="text-ink">{t(`claim.${r.claim.value}`)}</span>
                        <ProvenanceBadge source={r.claim.source} compact />
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-faint">{t('quest.deadline')}</dt>
                      <dd>
                        <CountdownChip expiresAt={q.deadline.expiresAt} bucket={urgencyBucket(q, now, timeZone, state.settings.soonThresholdHours)} now={now} />
                      </dd>
                    </div>
                  </dl>

                  {r.availabilityConditions && (
                    <p className="mt-3 rounded-lg bg-bg/40 px-2.5 py-2 text-[12px] text-muted">
                      <span className="label mb-0.5 block !text-[10px]">{t('reward.conditions')}</span>
                      {r.availabilityConditions}
                    </p>
                  )}
                  {r.claimInstructions && (
                    <p className="mt-2 whitespace-pre-wrap rounded-lg bg-bg/40 px-2.5 py-2 text-[12px] text-muted">
                      <span className="label mb-0.5 block !text-[10px]">{t('reward.instructions')}</span>
                      {r.claimInstructions}
                    </p>
                  )}

                  <div className="mt-auto flex gap-2 pt-4">
                    {r.officialUrl && (
                      <button className="btn-ghost flex-1" onClick={() => call('external:open', r.officialUrl!)}>
                        <Icon.External size={14} />
                        {t('reward.openOfficial')}
                      </button>
                    )}
                    <button className="btn-quiet" onClick={() => editQuest(q.id)} aria-label={t('common.edit')}>
                      <Icon.Edit size={15} />
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </>
  )
}
