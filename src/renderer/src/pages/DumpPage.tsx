import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Archive, Power, Play, Square, FolderOpen } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Toggle, ConsoleBox } from '../components/ui'
import { DU_DEFAULT_CONFIG, DU_MAX_LIMIT, type DuConfig, type DuState } from '@shared/dump'

const EMPTY: DuState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...DU_DEFAULT_CONFIG },
  progress: { running: false, fetched: 0, lastPath: null },
  logs: []
}

const LINK_STYLE: Record<DuState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function DumpPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<DuState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.dump.getState().then(setState)
    return window.dump.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const p = state.progress
  const patch = (x: Partial<DuConfig>): void => {
    void window.dump.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Archive className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.dump.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('du.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`du.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('du.connTitle')} hint={t('du.connHint')} />
        <Field label={t('du.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.dump.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('du.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dump.disconnect().then(setState)}>
              <Power className="size-4" /> {t('du.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.dump.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('du.connecting') : t('du.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('du.cfgTitle')} hint={t('du.cfgHint')} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px]">
          <Field label={t('du.channel')} hint={t('du.channelHint')}>
            <input
              className="input"
              value={c.channelId}
              placeholder={t('du.channelPh')}
              onChange={(e) => patch({ channelId: e.target.value.replace(/\D/g, '') })}
            />
          </Field>
          <Field label={t('du.limit')} hint={t('du.limitHint')}>
            <input
              className="input"
              type="number"
              min={0}
              max={DU_MAX_LIMIT}
              value={c.limit}
              onChange={(e) => patch({ limit: Math.max(0, Math.min(DU_MAX_LIMIT, Number(e.target.value) || 0)) })}
            />
          </Field>
        </div>
        <div className="space-y-3 border-t border-white/5 pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t('du.attachments')}</div>
              <div className="text-[12px] text-muted">{t('du.attachmentsHint')}</div>
            </div>
            <Toggle on={c.attachments} onChange={(v) => patch({ attachments: v })} label={t('du.attachments')} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t('du.html')}</div>
              <div className="text-[12px] text-muted">{t('du.htmlHint')}</div>
            </div>
            <Toggle on={c.html} onChange={(v) => patch({ html: v })} label={t('du.html')} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-white/5 pt-4">
          {p.running ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dump.stop().then(setState)}>
              <Square className="size-4" /> {t('du.stop')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!online || !c.channelId}
              onClick={() => void window.dump.run().then(setState)}
            >
              <Play className="size-4" /> {t('du.run')}
            </button>
          )}
          <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.dump.openFolder().then(setState)}>
            <FolderOpen className="size-4" /> {t('du.openFolder')}
          </button>
          {(p.running || p.fetched > 0) && (
            <span className="text-[12px] text-muted">
              {t('du.fetched')}: <b className="text-ink">{p.fetched}</b>
            </span>
          )}
        </div>
      </Card>

      <ConsoleBox
        title={t('du.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.dump.clearLog().then(setState)}>
            {t('du.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('du.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div
              key={i}
              className={cx(
                l.level === 'error' && 'text-rose-400',
                l.level === 'warn' && 'text-amber-300',
                l.level === 'ok' && 'text-emerald-300',
                l.level === 'done' && 'text-emerald-400'
              )}
            >
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
