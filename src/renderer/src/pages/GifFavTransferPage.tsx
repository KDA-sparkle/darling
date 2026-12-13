import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Eye, FolderOpen, ImagePlay, RotateCcw, Send } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { GftState } from '@shared/giffavtransfer'

const EMPTY: GftState = {
  accounts: [],
  sourceId: null,
  targetId: null,
  busy: false,
  preview: null,
  lastBackup: null,
  logs: []
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }): ReactNode {
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={cx('mt-0.5 text-[18px] font-semibold', accent ? 'text-emerald-300' : 'text-ink')}>{value}</div>
    </div>
  )
}

export function GifFavTransferPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GftState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.giffavtransfer.getState().then(setState)
    return window.giffavtransfer.onEvent(setState)
  }, [])

  const same = !!state.sourceId && state.sourceId === state.targetId
  const ready = !!state.sourceId && !!state.targetId && !same && !state.busy
  const p = state.preview

  const accountSelect = (value: string | null, onChange: (id: string | null) => void): ReactNode => (
    <select className="input" value={value ?? ''} disabled={state.busy} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{t('gft.placeholder')}</option>
      {state.accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.label}
          {a.username ? ` (${a.username})` : ''}
        </option>
      ))}
    </select>
  )

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ImagePlay className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.giffavtransfer.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gft.subtitle')}</p>
        </div>
      </header>

      {state.accounts.length < 2 ? (
        <Card>
          <EmptyState icon={<ImagePlay className="size-6" />} text={t('gft.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('gft.pairTitle')} hint={t('gft.pairHint')} />
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
              <Field label={t('gft.source')}>{accountSelect(state.sourceId, (id) => void window.giffavtransfer.setSource(id).then(setState))}</Field>
              <ArrowRight className="mb-2.5 size-4 text-muted" />
              <Field label={t('gft.target')}>{accountSelect(state.targetId, (id) => void window.giffavtransfer.setTarget(id).then(setState))}</Field>
            </div>
            {same && <div className="text-[12px] text-rose-400">{t('gft.sameAccount')}</div>}
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-quiet inline-flex items-center gap-2" disabled={!ready} onClick={() => void window.giffavtransfer.preview().then(setState)}>
                <Eye className="size-4" /> {t('gft.preview')}
              </button>
              <button className="btn-primary inline-flex items-center gap-2" disabled={!ready} onClick={() => void window.giffavtransfer.transfer().then(setState)}>
                <Send className="size-4" /> {t('gft.transfer')}
              </button>
              {state.busy && <span className="text-[12px] text-amber-300">{t('gft.working')}</span>}
            </div>
            <p className="text-[12px] text-muted">{t('gft.mergeHint')}</p>
          </Card>

          {p && (
            <Card className="space-y-3">
              <SectionTitle title={t('gft.resultTitle')} />
              <div className="grid grid-cols-3 gap-3">
                <Stat label={t('gft.srcCount')} value={p.sourceCount} />
                <Stat label={t('gft.dstCount')} value={p.targetCount} />
                <Stat label={t('gft.newCount')} value={p.newCount} accent={p.newCount > 0} />
              </div>
            </Card>
          )}

          <Card className="space-y-3">
            <SectionTitle title={t('gft.backupTitle')} hint={t('gft.backupHint')} />
            <div className="text-[12.5px] text-muted">
              {state.lastBackup ? `${t('gft.lastBackup')} ${new Date(state.lastBackup.at).toLocaleString()}` : t('gft.noBackup')}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="btn-quiet inline-flex items-center gap-2"
                disabled={!state.lastBackup || state.busy}
                onClick={() => {
                  if (window.confirm(t('gft.confirmRestore'))) void window.giffavtransfer.restore().then(setState)
                }}
              >
                <RotateCcw className="size-4" /> {t('gft.restore')}
              </button>
              <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.giffavtransfer.openFolder()}>
                <FolderOpen className="size-4" /> {t('gft.openFolder')}
              </button>
            </div>
          </Card>

          <p className="text-[12px] text-amber-300/80">{t('gft.warning')}</p>
        </>
      )}

      <ConsoleBox
        title={t('gft.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.giffavtransfer.clearLog().then(setState)}>
            {t('gft.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('gft.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-300', l.level === 'ok' && 'text-emerald-300')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
