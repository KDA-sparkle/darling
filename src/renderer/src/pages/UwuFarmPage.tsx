import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Sparkles, Power, Play } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox } from '../components/ui'
import { UW_DEFAULT_CONFIG, UW_FLOOR_SECONDS, type UwConfig, type UwState } from '@shared/uwufarm'

const EMPTY: UwState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  paused: false,
  config: { ...UW_DEFAULT_CONFIG },
  counts: { hunt: 0, battle: 0, daily: 0, sell: 0 },
  startedAt: null,
  logs: []
}

const LINK_STYLE: Record<UwState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function UwuFarmPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UwState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.uwufarm.getState().then(setState)
    return window.uwufarm.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const n = state.counts
  const patch = (x: Partial<UwConfig>): void => {
    void window.uwufarm.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Sparkles className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.uwufarm.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('uw.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`uw.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('uw.connTitle')} hint={t('uw.connHint')} />
        <Field label={t('uw.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.uwufarm.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('uw.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.uwufarm.disconnect().then(setState)}>
              <Power className="size-4" /> {t('uw.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.uwufarm.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('uw.connecting') : t('uw.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-semibold text-ink">{t('uw.master')}</div>
            <div className="mt-0.5 text-[12px] text-muted">{t('uw.masterHint')}</div>
          </div>
          <Toggle on={state.enabled} onChange={(v) => void window.uwufarm.setEnabled(v).then(setState)} label={t('uw.master')} />
        </div>
        {state.paused && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-3 py-2">
            <span className="text-[12px] text-amber-300">{t('uw.captcha')}</span>
            <button className="btn-quiet inline-flex items-center gap-1.5 !py-1" onClick={() => void window.uwufarm.resume().then(setState)}>
              <Play className="size-4" /> {t('uw.resume')}
            </button>
          </div>
        )}
        {state.enabled && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
            <span>hunt: <b className="text-ink">{n.hunt}</b></span>
            <span>battle: <b className="text-ink">{n.battle}</b></span>
            <span>daily: <b className="text-ink">{n.daily}</b></span>
            <span>sell: <b className="text-ink">{n.sell}</b></span>
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('uw.cfgTitle')} hint={t('uw.cfgHint')} />
        <Field label={t('uw.channel')} hint={t('uw.channelHint')}>
          <input className="input" value={c.channelId} placeholder={t('uw.channelPh')} onChange={(e) => patch({ channelId: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <Toggle on={c.hunt} onChange={(v) => patch({ hunt: v })} /> {t('uw.hunt')}
          </label>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <Toggle on={c.battle} onChange={(v) => patch({ battle: v })} /> {t('uw.battle')}
          </label>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <Toggle on={c.daily} onChange={(v) => patch({ daily: v })} /> {t('uw.daily')}
          </label>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <Toggle on={c.sell} onChange={(v) => patch({ sell: v })} /> {t('uw.sell')}
          </label>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label={t('uw.huntLo')} hint={`min ${UW_FLOOR_SECONDS}s`}>
            <input className="input" type="number" min={UW_FLOOR_SECONDS} value={c.huntLo} onChange={(e) => patch({ huntLo: Math.max(UW_FLOOR_SECONDS, Number(e.target.value) || UW_FLOOR_SECONDS) })} />
          </Field>
          <Field label={t('uw.huntHi')}>
            <input className="input" type="number" min={UW_FLOOR_SECONDS} value={c.huntHi} onChange={(e) => patch({ huntHi: Math.max(UW_FLOOR_SECONDS, Number(e.target.value) || UW_FLOOR_SECONDS) })} />
          </Field>
          <Field label={t('uw.battleLo')}>
            <input className="input" type="number" min={UW_FLOOR_SECONDS} value={c.battleLo} onChange={(e) => patch({ battleLo: Math.max(UW_FLOOR_SECONDS, Number(e.target.value) || UW_FLOOR_SECONDS) })} />
          </Field>
          <Field label={t('uw.battleHi')}>
            <input className="input" type="number" min={UW_FLOOR_SECONDS} value={c.battleHi} onChange={(e) => patch({ battleHi: Math.max(UW_FLOOR_SECONDS, Number(e.target.value) || UW_FLOOR_SECONDS) })} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('uw.sellEvery')}>
            <input className="input" type="number" min={1} value={c.sellEveryMin} onChange={(e) => patch({ sellEveryMin: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <Toggle on={c.prefixSpace} onChange={(v) => patch({ prefixSpace: v })} /> {t('uw.prefixSpace')}
            </label>
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <Toggle on={c.pingOnCaptcha} onChange={(v) => patch({ pingOnCaptcha: v })} /> {t('uw.pingCaptcha')}
            </label>
          </div>
        </div>
        <p className="text-[12px] text-amber-400/80">{t('uw.warn')}</p>
      </Card>

      <ConsoleBox
        title={t('uw.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.uwufarm.clearLog().then(setState)}>
            {t('uw.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('uw.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'captcha' && 'text-amber-400', l.level === 'done' && 'text-emerald-400')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
