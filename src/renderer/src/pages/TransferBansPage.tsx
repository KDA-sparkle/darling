import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Gavel, Power, RefreshCw, Square, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { TbState } from '@shared/transferbans'

const EMPTY: TbState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  progress: { running: false, done: 0, total: 0, ok: 0, failed: 0, sourceId: null, targetId: null },
  logs: []
}

const LINK_STYLE: Record<TbState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function TransferBansPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<TbState>(EMPTY)
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.transferbans.getState().then(setState)
    return window.transferbans.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const p = state.progress
  const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0

  const start = (): void => {
    if (source && target && source !== target) void window.transferbans.transfer(source, target)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Gavel className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.transferbans.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('tb.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`tb.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Gavel className="size-6" />} text={t('tb.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('tb.connTitle')} hint={t('tb.connHint')} />
            <Field label={t('tb.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.transferbans.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('tb.accountPlaceholder')}</option>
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
                <>
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.transferbans.disconnect().then(setState)}>
                    <Power className="size-4" /> {t('tb.disconnect')}
                  </button>
                  <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.transferbans.refresh().then(setState)}>
                    <RefreshCw className="size-4" /> {t('tb.refresh')}
                  </button>
                </>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.transferbans.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('tb.connecting') : t('tb.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          {online && (
            <Card className="space-y-4">
              <SectionTitle title={t('tb.transferTitle')} hint={t('tb.transferHint')} />
              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
                <Field label={t('tb.source')}>
                  <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                    <option value="">{t('tb.guildPlaceholder')}</option>
                    {state.guilds.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="pb-2.5 text-faint">
                  <ArrowLeftRight className="size-5" />
                </div>
                <Field label={t('tb.target')}>
                  <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">{t('tb.guildPlaceholder')}</option>
                    {state.guilds.map((g) => (
                      <option key={g.id} value={g.id} disabled={!g.canBan}>
                        {g.name}
                        {g.canBan ? '' : ` (${t('tb.noPerm')})`}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="flex items-center gap-3">
                {p.running ? (
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.transferbans.cancel().then(setState)}>
                    <Square className="size-4" /> {t('tb.cancel')}
                  </button>
                ) : (
                  <button
                    className="btn-primary inline-flex items-center gap-2"
                    disabled={!source || !target || source === target}
                    onClick={start}
                  >
                    <ArrowLeftRight className="size-4" /> {t('tb.transfer')}
                  </button>
                )}
              </div>
              {(p.running || p.total > 0) && (
                <div className="space-y-2">
                  <div className="h-2 overflow-hidden rounded-full bg-base/60">
                    <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="text-[12px] text-muted">
                    {p.done}/{p.total} · {t('tb.ok')} {p.ok} · {t('tb.failed')} {p.failed}
                  </div>
                </div>
              )}
            </Card>
          )}

          <ConsoleBox
            title={t('tb.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.transferbans.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('tb.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('tb.logEmpty')}</span>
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
