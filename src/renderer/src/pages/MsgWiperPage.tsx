import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Flame, Power, Play, Square, Plus, Trash2, AlertTriangle } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Segmented, ConsoleBox } from '../components/ui'
import { MW_DEFAULT_CONFIG, MW_MAX_CAP, type MwConfig, type MwScope, type MwState } from '@shared/msgwiper'

const EMPTY: MwState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...MW_DEFAULT_CONFIG },
  progress: { running: false, scanned: 0, deleted: 0, failed: 0, channelsDone: 0, channelsTotal: 0 },
  logs: []
}

const LINK_STYLE: Record<MwState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function MsgWiperPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<MwState>(EMPTY)
  const [wl, setWl] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.msgwiper.getState().then(setState)
    return window.msgwiper.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const p = state.progress
  const patch = (x: Partial<MwConfig>): void => {
    void window.msgwiper.setConfig(x).then(setState)
  }

  const scopeOptions: { value: MwScope; label: string }[] = [
    { value: 'channel', label: t('mw.scopeChannel') },
    { value: 'server', label: t('mw.scopeServer') },
    { value: 'dms', label: t('mw.scopeDms') }
  ]

  const needsTarget = c.scope === 'channel' || c.scope === 'server'
  const canRun = online && !p.running && (!needsTarget || !!c.targetId)

  // Deleting cannot be undone: nothing is sent until the user has confirmed, and
  // the main process only runs exactly what was confirmed.
  const run = (): void => {
    const account = state.accounts.find((a) => a.id === state.accountId)
    const who = [account?.label, state.tag ?? account?.username].filter(Boolean).join(' · ')
    const lines = [
      t('mw.confirm.account', { account: who }),
      t(`mw.confirm.scope.${c.scope}`, { id: c.targetId }),
      t('mw.confirm.max', { max: c.maxDeletes }),
      c.afterDate ? t('mw.confirm.after', { date: c.afterDate }) : '',
      c.beforeDate ? t('mw.confirm.before', { date: c.beforeDate }) : '',
      !c.afterDate && !c.beforeDate ? t('mw.confirm.anyDate') : '',
      c.whitelist.length ? t('mw.confirm.spared', { ids: c.whitelist.join(', ') }) : '',
      '',
      t('mw.confirm.final')
    ]
    if (!window.confirm(lines.filter((l, i) => l || i === lines.length - 2).join('\n'))) return
    void window.msgwiper.run({ accountId: state.accountId, config: c }).then(setState)
  }

  const addWl = (): void => {
    const id = wl.replace(/\D/g, '')
    if (!/^\d{5,}$/.test(id) || c.whitelist.includes(id)) return
    patch({ whitelist: [...c.whitelist, id] })
    setWl('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Flame className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.msgwiper.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('mw.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`mw.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-rose-400/25 bg-rose-500/10 p-3.5 text-[12.5px] text-rose-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>{t('mw.warning')}</span>
      </div>

      <Card className="space-y-4">
        <SectionTitle title={t('mw.connTitle')} hint={t('mw.connHint')} />
        <Field label={t('mw.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.msgwiper.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('mw.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.msgwiper.disconnect().then(setState)}>
              <Power className="size-4" /> {t('mw.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.msgwiper.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('mw.connecting') : t('mw.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('mw.cfgTitle')} hint={t('mw.cfgHint')} />
        <Field label={t('mw.scope')} hint={t('mw.scopeHint')}>
          <Segmented value={c.scope} options={scopeOptions} onChange={(v) => patch({ scope: v })} />
        </Field>
        {needsTarget && (
          <Field label={c.scope === 'channel' ? t('mw.channelId') : t('mw.serverId')} hint={c.scope === 'channel' ? t('mw.channelIdHint') : t('mw.serverIdHint')}>
            <input className="input" value={c.targetId} placeholder={t('mw.idPh')} onChange={(e) => patch({ targetId: e.target.value.replace(/\D/g, '') })} />
          </Field>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t('mw.afterDate')} hint={t('mw.dateHint')}>
            <input className="input" type="date" value={c.afterDate} onChange={(e) => patch({ afterDate: e.target.value })} />
          </Field>
          <Field label={t('mw.beforeDate')} hint={t('mw.dateHint')}>
            <input className="input" type="date" value={c.beforeDate} onChange={(e) => patch({ beforeDate: e.target.value })} />
          </Field>
          <Field label={t('mw.max')} hint={`max ${MW_MAX_CAP}`}>
            <input
              className="input"
              type="number"
              min={1}
              max={MW_MAX_CAP}
              value={c.maxDeletes}
              onChange={(e) => patch({ maxDeletes: Math.max(1, Math.min(MW_MAX_CAP, Number(e.target.value) || 1)) })}
            />
          </Field>
        </div>

        <Field label={t('mw.whitelist')} hint={t('mw.whitelistHint')}>
          <div className="flex gap-2">
            <input className="input flex-1" placeholder={t('mw.idPh')} value={wl} onChange={(e) => setWl(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && addWl()} />
            <button className="btn-primary inline-flex items-center gap-1" disabled={!/^\d{5,}$/.test(wl)} onClick={addWl}>
              <Plus className="size-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {c.whitelist.map((id) => (
              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-1 font-mono text-[12px] text-ink ring-1 ring-white/5">
                {id}
                <button className="opacity-50 transition hover:text-danger hover:opacity-100" onClick={() => patch({ whitelist: c.whitelist.filter((x) => x !== id) })}>
                  <Trash2 className="size-3" />
                </button>
              </span>
            ))}
          </div>
        </Field>

        <div className="flex flex-wrap items-center gap-3 border-t border-white/5 pt-4">
          {p.running ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.msgwiper.stop().then(setState)}>
              <Square className="size-4" /> {t('mw.stop')}
            </button>
          ) : (
            <button className="btn-primary inline-flex items-center gap-2" disabled={!canRun} onClick={run}>
              <Play className="size-4" /> {t('mw.run')}
            </button>
          )}
          {(p.running || p.deleted > 0 || p.scanned > 0) && (
            <span className="text-[12px] text-muted">
              {t('mw.deleted')}: <b className="text-ink">{p.deleted}</b> · {t('mw.scanned')}: {p.scanned}
              {p.channelsTotal ? ` · ${t('mw.channels')}: ${p.channelsDone}/${p.channelsTotal}` : ''}
              {p.failed ? ` · ${t('mw.failed')}: ${p.failed}` : ''}
            </span>
          )}
        </div>
      </Card>

      <ConsoleBox
        title={t('mw.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.msgwiper.clearLog().then(setState)}>
            {t('mw.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('mw.logEmpty')}</span>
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
