import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_FILTER, allTags, filterQuests, type QuestFilter, type SortKey, type UrgencyBucket } from '@tracker-shared/quests'
import { Icon } from '../components/Icons'
import { ImportModal } from '../components/ImportModal'
import { QuestCard } from '../components/QuestCard'
import { EmptyState, PageHeader, Select, cx } from '../components/ui'
import { CATEGORIES, STATUSES } from '../lib/labels'
import { useApp } from '../lib/store'

export function Quests() {
  const { state, now, timeZone, t, editQuest, searchRef } = useApp()
  const [f, setF] = useState<QuestFilter>(() => ({ ...DEFAULT_FILTER, search: searchRef.current?.value ?? '' }))
  const [importing, setImporting] = useState(false)
  const set = <K extends keyof QuestFilter>(k: K, v: QuestFilter[K]) => setF((x) => ({ ...x, [k]: v }))

  useEffect(() => {
    const onSearch = (e: Event) => set('search', String((e as CustomEvent).detail ?? ''))
    window.addEventListener('dqm:search', onSearch)
    return () => window.removeEventListener('dqm:search', onSearch)
  }, [])

  const list = useMemo(
    () => filterQuests(state.quests, f, now, timeZone, state.settings.soonThresholdHours),
    [state.quests, f, now, timeZone, state.settings.soonThresholdHours]
  )
  const tags = allTags(state.quests)
  const filtered = JSON.stringify({ ...f, sort: 'x' }) !== JSON.stringify({ ...DEFAULT_FILTER, sort: 'x' })

  return (
    <>
      <PageHeader
        title={t('nav.quests')}
        subtitle={t('quests.subtitle')}
        actions={
          <>
            <button className="btn-ghost" onClick={() => setImporting(true)}>
              <Icon.Upload size={16} />
              {t('import.open')}
            </button>
            <button className="btn-primary" onClick={() => editQuest(null)}>
              <Icon.Plus size={16} />
              {t('quest.new')}
            </button>
          </>
        }
      />

      <div className="panel mb-5 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[200px] flex-1">
          <Icon.Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-9" value={f.search} onChange={(e) => set('search', e.target.value)} placeholder={t('quests.searchPlaceholder')} aria-label={t('quests.searchPlaceholder')} />
        </div>
        <Select
          className="!w-auto"
          label={t('quest.status')}
          value={f.status}
          onChange={(v) => set('status', v)}
          options={[
            { value: 'active', label: t('filter.active') },
            { value: 'all', label: t('filter.allStatuses') },
            ...STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))
          ]}
        />
        <Select
          className="!w-auto"
          label={t('quest.category')}
          value={f.category}
          onChange={(v) => set('category', v)}
          options={[{ value: 'all', label: t('filter.allCategories') }, ...CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))]}
        />
        <Select<UrgencyBucket | 'all'>
          className="!w-auto"
          label={t('filter.deadline')}
          value={f.bucket}
          onChange={(v) => set('bucket', v)}
          options={[
            { value: 'all', label: t('filter.anyDeadline') },
            ...(['soon', 'today', 'later', 'none', 'expired'] as const).map((b) => ({ value: b, label: t(`bucket.${b}`) }))
          ]}
        />
        {tags.length > 0 && (
          <Select
            className="!w-auto"
            label={t('quest.tags')}
            value={f.tag ?? ''}
            onChange={(v) => set('tag', v || null)}
            options={[{ value: '', label: t('filter.anyTag') }, ...tags.map((x) => ({ value: x, label: `#${x}` }))]}
          />
        )}
        <button
          className={cx('btn-ghost', f.favoritesOnly && '!border-accent/50 !text-accent')}
          aria-pressed={f.favoritesOnly}
          onClick={() => set('favoritesOnly', !f.favoritesOnly)}
        >
          <Icon.Heart filled={f.favoritesOnly} size={15} />
          {t('filter.favorites')}
        </button>
        <Select<SortKey>
          className="!w-auto"
          label={t('filter.sort')}
          value={f.sort}
          onChange={(v) => set('sort', v)}
          options={(['deadline', 'priority', 'effort', 'title', 'updated'] as const).map((s) => ({ value: s, label: t(`sort.${s}`) }))}
        />
        {filtered && (
          <button className="btn-quiet" onClick={() => setF(DEFAULT_FILTER)}>
            {t('filter.reset')}
          </button>
        )}
      </div>

      <p className="mb-3 text-[12px] text-faint" aria-live="polite">
        {t('quests.count', { n: list.length, total: state.quests.length })}
      </p>

      {list.length ? (
        <div className="grid grid-cols-3 gap-4 max-[1250px]:grid-cols-2 max-[800px]:grid-cols-1">
          {list.map((q) => (
            <QuestCard key={q.id} quest={q} />
          ))}
        </div>
      ) : (
        <div className="panel">
          {state.quests.length === 0 ? (
            <EmptyState
              icon="Scroll"
              title={t('quests.emptyTitle')}
              body={t('quests.emptyBody')}
              action={
                <div className="flex gap-2">
                  <button className="btn-primary" onClick={() => editQuest(null)}>
                    <Icon.Plus size={16} />
                    {t('quest.new')}
                  </button>
                  <button className="btn-ghost" onClick={() => setImporting(true)}>
                    <Icon.Upload size={16} />
                    {t('import.open')}
                  </button>
                </div>
              }
            />
          ) : (
            <EmptyState icon="Search" title={t('quests.noMatchTitle')} body={t('quests.noMatchBody')} action={<button className="btn-ghost" onClick={() => setF(DEFAULT_FILTER)}>{t('filter.reset')}</button>} />
          )}
        </div>
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  )
}
