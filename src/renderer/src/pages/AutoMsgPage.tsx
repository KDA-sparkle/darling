import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Send, Power, Trash2, Play, Square } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { AmState } from '@shared/automsg'

const EMPTY: AmState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  tasks: [],
  logs: []
}

const LINK_STYLE: Record<AmState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function AutoMsgPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<AmState>(EMPTY)
  const [channel, setChannel] = useState('')
  const [message, setMessage] = useState('')
  const [interval, setIntervalSec] = useState('60')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.automsg.getState().then(setState)
    return window.automsg.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const add = (): void => {
    if (!channel.trim() || !message.trim()) return
    void window.automsg.addTask({ channelId: channel.trim(), message, intervalSeconds: Math.max(5, Number(interval) || 60) }).then(setState)
    setChannel('')
    setMessage('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Send className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.automsg.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('am.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`am.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Send className="size-6" />} text={t('am.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('am.connTitle')} hint={t('am.connHint')} />
            <Field label={t('am.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.automsg.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('am.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.automsg.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('am.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.automsg.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('am.connecting') : t('am.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('am.newTitle')} hint={t('am.newHint')} />
            <div className="grid grid-cols-[1fr_140px] gap-3">
              <Field label={t('am.channelId')}>
                <input className="input" placeholder="1234567890123456789" inputMode="numeric" value={channel} onChange={(e) => setChannel(e.target.value.trim())} />
              </Field>
              <Field label={t('am.interval')}>
                <input className="input" type="number" min={5} value={interval} onChange={(e) => setIntervalSec(e.target.value)} />
              </Field>
            </div>
            <Field label={t('am.message')}>
              <textarea className="input min-h-[72px]" value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
            <button className="btn-primary inline-flex items-center gap-2" disabled={!channel.trim() || !message.trim()} onClick={add}>
              <Send className="size-4" /> {t('am.add')}
            </button>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('am.tasksTitle')} />
              {state.tasks.some((x) => x.running) && (
                <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.automsg.stopAll().then(setState)}>
                  <Square className="size-3" /> {t('am.stopAll')}
                </button>
              )}
            </div>
            {state.tasks.length === 0 ? (
              <EmptyState text={t('am.tasksEmpty')} />
            ) : (
              <div className="space-y-2">
                {state.tasks.map((task) => (
                  <div key={task.id} className="flex items-start gap-3 rounded-lg border border-line/10 bg-base/40 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink">
                        <span className="font-mono text-[12px] text-faint">{task.channelId}</span> · {task.intervalSeconds}s
                        {task.running && <span className="ml-2 text-[11px] text-emerald-400">● {t('am.running')}</span>}
                      </div>
                      <div className="truncate text-[12px] text-muted">{task.message}</div>
                      <div className="text-[11px] text-faint">
                        {t('am.sent')}: {task.sent}
                        {task.error ? ` · ${task.error}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {task.running ? (
                        <button className="btn-ghost !px-2 !py-1" disabled={!online} onClick={() => void window.automsg.stopTask(task.id).then(setState)}>
                          <Square className="size-3.5" />
                        </button>
                      ) : (
                        <button className="btn-ghost !px-2 !py-1" disabled={!online} onClick={() => void window.automsg.startTask(task.id).then(setState)}>
                          <Play className="size-3.5" />
                        </button>
                      )}
                      <button className="btn-ghost !px-2 !py-1 text-rose-300" onClick={() => void window.automsg.removeTask(task.id).then(setState)}>
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('am.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.automsg.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('am.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('am.logEmpty')}</span>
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
