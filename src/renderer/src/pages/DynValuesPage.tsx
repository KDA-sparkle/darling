import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Braces, Copy, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Segmented, EmptyState, PageHeader } from '../components/ui'
import { dvFormatDuration, dvParseDuration, DV_KEY_RE, type DvMode, type DvState, type DvValue } from '@shared/dynvalues'

const EMPTY: DvState = { values: [], available: [] }

interface Draft {
  /** Key of the value being edited (null = creating a new one). */
  editing: string | null
  key: string
  interval: string
  mode: DvMode
  items: string
}

const NEW_DRAFT: Draft = { editing: null, key: '', interval: '30s', mode: 'sequence', items: '' }

const SOURCE_STYLE: Record<string, string> = {
  builtin: 'bg-sky-500/10 text-sky-300 ring-sky-400/20',
  dynvalues: 'bg-violet-500/10 text-violet-300 ring-violet-400/20',
  lyrics: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/20'
}

export function DynValuesPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<DvState>(EMPTY)
  const [draft, setDraft] = useState<Draft>(NEW_DRAFT)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    void window.dynvalues.getState().then(setState)
    const off = window.dynvalues.onEvent(setState)
    // The values rotate on their own: refresh the live preview every second.
    const iv = setInterval(() => void window.dynvalues.getState().then(setState), 1000)
    return () => {
      off()
      clearInterval(iv)
    }
  }, [])

  const keyOk = DV_KEY_RE.test(draft.key.trim())
  const items = draft.items
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

  const save = async (): Promise<void> => {
    setErr(null)
    if (!keyOk) return setErr('mod.dynvalues.errKey')
    if (!items.length) return setErr('mod.dynvalues.errItems')
    const value: DvValue = { key: draft.key.trim(), items, intervalSec: dvParseDuration(draft.interval), mode: draft.mode }
    const r = await window.dynvalues.save(value, draft.editing)
    setState(r.state)
    if (!r.ok) return setErr(r.error || 'mod.dynvalues.errKey')
    setDraft({ ...NEW_DRAFT })
  }

  const edit = (v: DvValue): void => {
    setErr(null)
    setDraft({ editing: v.key, key: v.key, interval: dvFormatDuration(v.intervalSec), mode: v.mode, items: v.items.join('\n') })
  }

  const remove = async (key: string): Promise<void> => {
    setState(await window.dynvalues.remove(key))
    if (draft.editing === key) setDraft({ ...NEW_DRAFT })
  }

  const copy = (key: string): void => {
    void navigator.clipboard.writeText(`{${key}}`)
    setCopied(key)
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1200)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader icon={<Braces className="size-6" />} title={t('mod.dynvalues.name')} subtitle={t('mod.dynvalues.subtitle')} />

      <Card className="space-y-4">
        <SectionTitle
          title={draft.editing ? t('mod.dynvalues.editTitle', { key: draft.editing }) : t('mod.dynvalues.newTitle')}
          hint={t('mod.dynvalues.formHint')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('mod.dynvalues.key')} hint={t('mod.dynvalues.keyHint')}>
            <input
              className={cx('input', draft.key && !keyOk && '!ring-rose-400/40')}
              value={draft.key}
              placeholder="my_status"
              onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
            />
          </Field>
          <Field label={t('mod.dynvalues.interval')} hint={t('mod.dynvalues.intervalHint', { s: dvParseDuration(draft.interval) })}>
            <input className="input" value={draft.interval} placeholder="30s" onChange={(e) => setDraft({ ...draft, interval: e.target.value })} />
          </Field>
        </div>
        <Field label={t('mod.dynvalues.mode')}>
          <Segmented<DvMode>
            value={draft.mode}
            onChange={(mode) => setDraft({ ...draft, mode })}
            options={[
              { value: 'sequence', label: t('mod.dynvalues.modeSequence') },
              { value: 'random', label: t('mod.dynvalues.modeRandom') }
            ]}
          />
        </Field>
        <Field label={t('mod.dynvalues.items', { n: items.length })} hint={t('mod.dynvalues.itemsHint')}>
          <textarea
            className="input min-h-[132px] font-mono text-[12.5px]"
            value={draft.items}
            placeholder={t('mod.dynvalues.itemsPlaceholder')}
            onChange={(e) => setDraft({ ...draft, items: e.target.value })}
          />
        </Field>
        {err && <p className="text-[12.5px] text-rose-300">{t(err)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary inline-flex items-center gap-2" onClick={() => void save()}>
            {draft.editing ? <Save className="size-4" /> : <Plus className="size-4" />}
            {draft.editing ? t('mod.dynvalues.save') : t('mod.dynvalues.create')}
          </button>
          {(draft.editing || draft.key || draft.items) && (
            <button
              className="btn-quiet inline-flex items-center gap-2"
              onClick={() => {
                setErr(null)
                setDraft({ ...NEW_DRAFT })
              }}
            >
              <X className="size-4" /> {t('mod.dynvalues.cancel')}
            </button>
          )}
        </div>
      </Card>

      <Card>
        <SectionTitle title={t('mod.dynvalues.listTitle', { n: state.values.length })} />
        {state.values.length === 0 ? (
          <EmptyState icon={<Braces className="size-6" />} text={t('mod.dynvalues.empty')} />
        ) : (
          <div className="space-y-2">
            {state.values.map((v) => {
              const live = state.available.find((a) => a.key === v.key)?.value ?? ''
              return (
                <div key={v.key} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2.5 ring-1 ring-line/10">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <code className="text-[13px] font-semibold text-violet-300">{`{${v.key}}`}</code>
                      <span className="text-[11px] text-faint">
                        {t('mod.dynvalues.summary', { n: v.items.length, every: dvFormatDuration(v.intervalSec) })} ·{' '}
                        {v.mode === 'random' ? t('mod.dynvalues.modeRandom') : t('mod.dynvalues.modeSequence')}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-muted">{t('mod.dynvalues.now', { v: live })}</div>
                  </div>
                  <button className="btn-ghost !px-2 !py-1" title={t('mod.dynvalues.copy')} onClick={() => copy(v.key)}>
                    {copied === v.key ? <span className="text-[11px] text-emerald-300">{t('mod.dynvalues.copied')}</span> : <Copy className="size-4" />}
                  </button>
                  <button className="btn-ghost !px-2 !py-1" title={t('mod.dynvalues.edit')} onClick={() => edit(v)}>
                    <Pencil className="size-4" />
                  </button>
                  <button className="btn-ghost !px-2 !py-1 hover:!text-danger" title={t('mod.dynvalues.delete')} onClick={() => void remove(v.key)}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle title={t('mod.dynvalues.availTitle')} hint={t('mod.dynvalues.availHint')} />
        <div className="space-y-1.5">
          {state.available.map((a) => (
            <div key={a.key} className="flex items-center gap-3 rounded-lg bg-base/30 px-3 py-2 ring-1 ring-line/10">
              <button className="shrink-0 font-mono text-[12.5px] text-ink hover:text-violet-300" title={t('mod.dynvalues.copy')} onClick={() => copy(a.key)}>
                {copied === a.key ? t('mod.dynvalues.copied') : `{${a.key}}`}
              </button>
              <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[10.5px] ring-1', SOURCE_STYLE[a.source] || SOURCE_STYLE.builtin)}>
                {t(`mod.dynvalues.source.${a.source}`)}
              </span>
              <span className="min-w-0 flex-1 truncate text-right text-[12px] text-muted">{a.value || t('mod.dynvalues.blank')}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
