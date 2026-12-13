import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Eraser, Power, Play, Square } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox } from '../components/ui'
import { DP_DEFAULT_CONFIG, DP_MAX_AMOUNT, type DpConfig, type DpState } from '@shared/dmpurge'

const EMPTY: DpState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...DP_DEFAULT_CONFIG },
  progress: { running: false, scanned: 0, deleted: 0, failed: 0, target: 0 },
  logs: []
}

const LINK_STYLE: Record<DpState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function DmPurgePage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<DpState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.dmpurge.getState().then(setState)
    return window.dmpurge.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const p = state.progress
  const patch = (x: Partial<DpConfig>): void => {
    void window.dmpurge.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Eraser className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.dmpurge.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('dp.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`dp.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('dp.connTitle')} hint={t('dp.connHint')} />
        <Field label={t('dp.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.dmpurge.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('dp.accountPlaceholder')}</option>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
                {a.username ? ` (${a.username})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-center gap-3">
          {online ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dmpurge.disconnect().then(setState)}>
              <Power className="size-4" /> {t('dp.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.dmpurge.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('dp.connecting') : t('dp.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('dp.cfgTitle')} hint={t('dp.cfgHint')} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px]">
          <Field label={t('dp.channel')} hint={t('dp.channelHint')}>
            <input
              className="input"
              value={c.channelId}
              placeholder={t('dp.channelPh')}
              onChange={(e) => patch({ channelId: e.target.value.replace(/\D/g, '') })}
            />
          </Field>
          <Field label={t('dp.amount')} hint={`max ${DP_MAX_AMOUNT}`}>
            <input
              className="input"
              type="number"
              min={1}
              max={DP_MAX_AMOUNT}
              value={c.amount}
              onChange={(e) => patch({ amount: Math.max(1, Math.min(DP_MAX_AMOUNT, Number(e.target.value) || 1)) })}
            />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          {p.running ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dmpurge.stop().then(setState)}>
              <Square className="size-4" /> {t('dp.stop')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!online || !c.channelId}
              onClick={() => void window.dmpurge.purge().then(setState)}
            >
              <Play className="size-4" /> {t('dp.run')}
            </button>
          )}
          {(p.running || p.deleted > 0 || p.scanned > 0) && (
            <span className="text-[12px] text-muted">
              {t('dp.deleted')}: <b className="text-ink">{p.deleted}</b>
              {p.target ? ` / ${p.target}` : ''} · {t('dp.scanned')}: {p.scanned}
              {p.failed ? ` · ${t('dp.failed')}: ${p.failed}` : ''}
            </span>
          )}
        </div>
      </Card>

      <ConsoleBox
        title={t('dp.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.dmpurge.clearLog().then(setState)}>
            {t('dp.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('dp.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'done' && 'text-emerald-400')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
