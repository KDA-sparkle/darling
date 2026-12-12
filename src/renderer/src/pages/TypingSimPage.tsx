import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Keyboard, Power, Square, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { TypState } from '@shared/typingsim'

const EMPTY: TypState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  run: { running: false, channelId: null, channelName: null, forever: false, endsAt: null },
  logs: []
}

const LINK_STYLE: Record<TypState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function TypingSimPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<TypState>(EMPTY)
  const [channel, setChannel] = useState('')
  const [seconds, setSeconds] = useState('0')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.typingsim.getState().then(setState)
    return window.typingsim.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const run = state.run

  const start = (): void => {
    if (channel.trim()) void window.typingsim.start(channel.trim(), Number(seconds) || 0)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Keyboard className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.typingsim.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('typ.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`typ.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Keyboard className="size-6" />} text={t('typ.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('typ.connTitle')} hint={t('typ.connHint')} />
            <Field label={t('typ.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.typingsim.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('typ.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.typingsim.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('typ.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.typingsim.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('typ.connecting') : t('typ.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          {online && (
            <Card className="space-y-4">
              <SectionTitle title={t('typ.runTitle')} hint={t('typ.runHint')} />
              <Field label={t('typ.channel')} hint={t('typ.channelHint')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  disabled={run.running}
                />
              </Field>
              <Field label={t('typ.seconds')} hint={t('typ.secondsHint')}>
                <input className="input w-40" type="number" min={0} value={seconds} onChange={(e) => setSeconds(e.target.value)} disabled={run.running} />
              </Field>
              <div className="flex items-center gap-3">
                {run.running ? (
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.typingsim.stop().then(setState)}>
                    <Square className="size-4" /> {t('typ.stop')}
                  </button>
                ) : (
                  <button className="btn-primary inline-flex items-center gap-2" disabled={!channel.trim()} onClick={start}>
                    <Keyboard className="size-4" /> {t('typ.start')}
                  </button>
                )}
                {run.running && (
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-emerald-300">
                    <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
                    #{run.channelName} {run.forever ? t('typ.foreverTag') : ''}
                  </span>
                )}
              </div>
            </Card>
          )}

          <ConsoleBox
            title={t('typ.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.typingsim.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('typ.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('typ.logEmpty')}</span>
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
