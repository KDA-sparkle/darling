import { useMemo, useRef, useState } from 'react'
import { blankQuest } from '@tracker-shared/defaults'
import { dedupeKey, parseQuests, type ParsedQuest } from '@tracker-shared/importParser'
import type { Quest } from '@tracker-shared/schemas'
import { toWallTime, zonedWallTimeToUtc } from '@tracker-shared/time'
import { useApp } from '../lib/store'
import { CATEGORIES, REWARD_TYPES } from '../lib/labels'
import { Icon } from './Icons'
import { Modal, Select, Toggle, cx } from './ui'

type Row = ParsedQuest & { include: boolean; duplicate: boolean }
type Tab = 'text' | 'image'

export function ImportModal({ onClose }: { onClose: () => void }) {
  const { t, call, toast, now, timeZone, state } = useApp()
  const [tab, setTab] = useState<Tab>('text')
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const existing = useMemo(() => new Set(state.quests.map((q) => dedupeKey(q.title))), [state.quests])

  const toRows = (parsed: ParsedQuest[]): Row[] => {
    const seen = new Set<string>()
    return parsed.map((p) => {
      const key = dedupeKey(p.title)
      const duplicate = existing.has(key) || seen.has(key)
      seen.add(key)
      return { ...p, include: !duplicate, duplicate }
    })
  }

  const runText = () => {
    const res = parseQuests(text, now, timeZone)
    setRows(toRows(res.quests))
    if (res.empty) toast('error', t('import.noneFound'))
  }

  const runImage = async (dataUrl: string) => {
    setBusy(true)
    try {
      const res = await call('import:ocr', { dataUrl })
      if (!res) return
      const parsed = parseQuests(res.text, now, timeZone)
      setText(res.text)
      setRows(toRows(parsed.quests))
      if (parsed.empty) toast('error', t('import.noneFound'))
    } finally {
      setBusy(false)
    }
  }

  const fileToDataUrl = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast('error', t('import.notImage'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' && void runImage(reader.result)
    reader.readAsDataURL(file)
  }

  const onPaste = (e: React.ClipboardEvent) => {
    const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'))
    if (item) {
      e.preventDefault()
      const file = item.getAsFile()
      if (file) fileToDataUrl(file)
    }
  }

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...p } : r)))

  const doImport = async () => {
    const chosen = rows!.filter((r) => r.include)
    if (!chosen.length) return
    let ok = 0
    for (const r of chosen) {
      const q = toQuest(r, now, state.settings)
      if (await call('quest:save', q)) ok++
    }
    toast(ok ? 'ok' : 'error', t('import.imported', { n: ok }))
    if (ok) onClose()
  }

  function toQuest(p: Row, nowDate: Date, settings: typeof state.settings): Quest {
    const base = blankQuest(nowDate, settings)
    return {
      ...base,
      title: (p.title || t('quest.untitled')).slice(0, 160),
      game: p.game.slice(0, 120),
      partner: p.partner.slice(0, 120),
      category: p.category,
      requirements: p.requirements.slice(0, 4000),
      estimatedMinutes: p.estimatedMinutes,
      deadline: p.expiresAt ? { expiresAt: p.expiresAt, source: 'manual' } : { expiresAt: null, source: 'unavailable' },
      reward: { ...base.reward, name: p.rewardName.slice(0, 120), type: p.rewardType },
      notes: p.timeAssumed ? t('import.assumedTimeNote') : '',
      status: 'not-started'
    }
  }

  const chosenCount = rows?.filter((r) => r.include).length ?? 0

  return (
    <Modal
      wide
      title={t('import.title')}
      onClose={onClose}
      footer={
        rows ? (
          <>
            <button className="btn-ghost mr-auto" onClick={() => setRows(null)}>
              <Icon.ChevronUp size={15} className="rotate-[-90deg]" />
              {t('import.back')}
            </button>
            <button className="btn-ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn-primary" onClick={doImport} disabled={!chosenCount}>
              <Icon.Download size={16} />
              {t('import.importN', { n: chosenCount })}
            </button>
          </>
        ) : undefined
      }
    >
      {!rows ? (
        <div>
          <p className="mb-4 text-[12.5px] text-muted">{t('import.subtitle')}</p>
          <div role="tablist" className="mb-4 flex gap-1 rounded-lg border border-line/[0.07] bg-bg/50 p-1">
            {(['text', 'image'] as Tab[]).map((x) => (
              <button
                key={x}
                role="tab"
                aria-selected={tab === x}
                onClick={() => setTab(x)}
                className={cx('flex-1 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition', tab === x ? 'bg-accent/15 text-ink' : 'text-muted hover:text-ink')}
              >
                {t(x === 'text' ? 'import.tabText' : 'import.tabImage')}
              </button>
            ))}
          </div>

          {tab === 'text' ? (
            <div>
              <ol className="mb-3 list-decimal space-y-0.5 pl-5 text-[12.5px] text-muted">
                <li>{t('import.textStep1')}</li>
                <li>{t('import.textStep2')}</li>
                <li>{t('import.textStep3')}</li>
              </ol>
              <textarea
                className="input min-h-[220px] font-mono text-[12px]"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t('import.textPlaceholder')}
                aria-label={t('import.tabText')}
              />
              <div className="mt-3 flex justify-end">
                <button className="btn-primary" onClick={runText} disabled={text.trim().length < 3}>
                  <Icon.Search size={15} />
                  {t('import.detect')}
                </button>
              </div>
            </div>
          ) : (
            <div onPaste={onPaste}>
              <div
                className="grid min-h-[220px] cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line/15 bg-bg/40 p-6 text-center transition hover:border-accent/40"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const f = e.dataTransfer.files[0]
                  if (f) fileToDataUrl(f)
                }}
              >
                {busy ? (
                  <div className="flex flex-col items-center gap-3 text-muted">
                    <Icon.Refresh size={28} className="animate-spin text-accent" />
                    {t('import.ocrRunning')}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-muted">
                    <Icon.Image size={30} className="text-accent" />
                    <p className="font-medium text-ink">{t('import.imageDrop')}</p>
                    <p className="max-w-sm text-[12px] text-faint">{t('import.imageHelp')}</p>
                  </div>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) fileToDataUrl(f)
                    e.target.value = ''
                  }}
                />
              </div>
              <p className="mt-3 flex items-start gap-2 text-[12px] text-faint">
                <Icon.Info size={14} className="mt-0.5 shrink-0" />
                {t('import.ocrAccuracy')}
              </p>
            </div>
          )}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-10 text-center text-muted">
          <Icon.Search size={28} className="mx-auto mb-3 text-faint" />
          {t('import.noneFound')}
        </div>
      ) : (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[12.5px] text-muted">{t('import.reviewHelp', { n: rows.length })}</p>
            <label className="flex items-center gap-2 text-[12px] text-muted">
              <Toggle label={t('import.selectAll')} checked={rows.every((r) => r.include)} onChange={(v) => setRows((rs) => rs!.map((r) => ({ ...r, include: v })))} />
              {t('import.selectAll')}
            </label>
          </div>
          <ul className="space-y-3">
            {rows.map((r, i) => (
              <ReviewRow key={i} row={r} index={i} onPatch={patch} timeZone={timeZone} />
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}

function ReviewRow({
  row: r,
  index: i,
  onPatch,
  timeZone
}: {
  row: Row
  index: number
  onPatch: (i: number, p: Partial<Row>) => void
  timeZone: string
}) {
  const { t } = useApp()
  const p = (patch: Partial<Row>) => onPatch(i, patch)
  return (
    <li className={cx('rounded-xl border bg-bg/40 p-3 transition', r.include ? 'border-line/[0.1]' : 'border-line/[0.05] opacity-55')}>
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={r.include} aria-label={t('import.include')} className="h-4 w-4 accent-[rgb(var(--accent))]" onChange={(e) => p({ include: e.target.checked })} />
        <input className="input !py-1.5 font-medium" value={r.title} onChange={(e) => p({ title: e.target.value })} aria-label={t('quest.title')} />
        {r.duplicate && (
          <span className="chip shrink-0 border-warn/30 bg-warn/10 text-warn" title={t('import.duplicateHint')}>
            {t('import.duplicate')}
          </span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-[1fr_1fr] gap-2 md:grid-cols-[1fr_1fr_auto_auto]">
        <input className="input !py-1.5 text-[12.5px]" value={r.game} onChange={(e) => p({ game: e.target.value })} placeholder={t('quest.game')} aria-label={t('quest.game')} />
        <input className="input !py-1.5 text-[12.5px]" value={r.rewardName} onChange={(e) => p({ rewardName: e.target.value })} placeholder={t('reward.name')} aria-label={t('reward.name')} />
        <Select className="!py-1.5 !text-[12.5px]" label={t('quest.category')} value={r.category} onChange={(v) => p({ category: v })} options={CATEGORIES.map((c) => ({ value: c, label: t(`category.${c}`) }))} />
        <Select className="!py-1.5 !text-[12.5px]" label={t('reward.type')} value={r.rewardType} onChange={(v) => p({ rewardType: v })} options={REWARD_TYPES.map((x) => ({ value: x, label: t(`rewardType.${x}`) }))} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px]">
        <label className="flex items-center gap-1.5 text-muted">
          <Icon.Hourglass size={13} />
          <input
            type="number"
            min={0}
            className="input !w-20 !py-1"
            value={r.estimatedMinutes ?? ''}
            placeholder={t('est.unknown')}
            aria-label={t('quest.estimate')}
            onChange={(e) => p({ estimatedMinutes: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })}
          />
          min
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          <Toggle
            label={t('import.hasDeadline')}
            checked={r.expiresAt !== null}
            onChange={(on) => p({ expiresAt: on ? new Date(Date.now() + 24 * 3600_000).toISOString() : null, timeAssumed: false })}
          />
          {t('quest.deadline')}
        </label>
        {r.expiresAt !== null && (
          <>
            <input
              type="datetime-local"
              className="input !w-auto !py-1"
              aria-label={t('quest.deadline')}
              value={toWallTime(new Date(r.expiresAt), timeZone)}
              onChange={(e) => e.target.value && p({ expiresAt: zonedWallTimeToUtc(e.target.value, timeZone).toISOString(), timeAssumed: false })}
            />
            {r.timeAssumed && <span className="chip border-warn/30 bg-warn/10 text-warn">{t('import.assumedTime')}</span>}
          </>
        )}
      </div>
      {r.warnings.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {r.warnings.map((w) => (
            <span key={w} className="chip border-line/15 text-faint">
              <Icon.Alert size={11} />
              {t(w as 'import.warn.noTitle')}
            </span>
          ))}
        </div>
      )}
    </li>
  )
}
