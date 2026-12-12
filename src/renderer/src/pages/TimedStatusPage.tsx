import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Clock, Plus, Power, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, ConsoleBox, EmptyState } from '../components/ui'
import type { TstState, TstStatus } from '@shared/timedstatus'

const EMPTY: TstState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { enabled: true, fallback: 'online', rules: [] },
  currentStatus: null,
  logs: []
}

const LINK_STYLE: Record<TstState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const STATUS_DOT: Record<TstStatus, string> = {
  online: 'bg-emerald-400',
  idle: 'bg-amber-400',
  dnd: 'bg-rose-400',
  invisible: 'bg-zinc-500'
}

const STATUSES: TstStatus[] = ['online', 'idle', 'dnd', 'invisible']

export function TimedStatusPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<TstState>(EMPTY)
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('17:00')
  const [status, setStatus] = useState<TstStatus>('dnd')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.timedstatus.getState().then(setState)
    return window.timedstatus.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const addRule = (): void => {
    void window.timedstatus.addRule({ start, end, status }).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Clock className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.timedstatus.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('tst.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`tst.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Clock className="size-6" />} text={t('tst.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('tst.connTitle')} hint={t('tst.connHint')} />
            <Field label={t('tst.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.timedstatus.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('tst.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.timedstatus.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('tst.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.timedstatus.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('tst.connecting') : t('tst.connect')}
                </button>
              )}
              {state.currentStatus && (
                <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                  <span className={cx('size-2.5 rounded-full', STATUS_DOT[state.currentStatus])} />
                  {t(`tst.status.${state.currentStatus}`)}
                </span>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('tst.cfgTitle')} hint={t('tst.cfgHint')} />
            <Row label={t('tst.enabled')} hint={t('tst.enabledHint')}>
              <Toggle on={cfg.enabled} onChange={(v) => void window.timedstatus.setConfig({ enabled: v }).then(setState)} />
            </Row>
            <Field label={t('tst.fallback')} hint={t('tst.fallbackHint')}>
              <select className="input w-48" value={cfg.fallback} onChange={(e) => void window.timedstatus.setConfig({ fallback: e.target.value as TstStatus }).then(setState)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`tst.status.${s}`)}
                  </option>
                ))}
              </select>
            </Field>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('tst.rulesTitle')} hint={t('tst.rulesHint')} />
            <div className="flex flex-wrap items-end gap-2">
              <Field label={t('tst.start')}>
                <input className="input w-28" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
              <Field label={t('tst.end')}>
                <input className="input w-28" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </Field>
              <Field label={t('tst.statusLabel')}>
                <select className="input w-40" value={status} onChange={(e) => setStatus(e.target.value as TstStatus)}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`tst.status.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <button className="btn-quiet mb-[1px] inline-flex items-center gap-2" onClick={addRule}>
                <Plus className="size-4" /> {t('tst.addRule')}
              </button>
            </div>
            {cfg.rules.length === 0 ? (
              <p className="text-[12px] text-faint">{t('tst.rulesEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {cfg.rules.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <span className={cx('size-2.5 shrink-0 rounded-full', STATUS_DOT[r.status])} />
                    <span className="font-mono text-[13px] text-ink">
                      {r.start} → {r.end}
                    </span>
                    <span className="text-[12px] text-muted">{t(`tst.status.${r.status}`)}</span>
                    <button className="ml-auto text-faint hover:text-rose-400" onClick={() => void window.timedstatus.removeRule(r.id).then(setState)}>
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('tst.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.timedstatus.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('tst.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('tst.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  {l.text}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
