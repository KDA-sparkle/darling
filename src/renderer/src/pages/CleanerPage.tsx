import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Trash2, Power, AlertTriangle, Play, Square } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, ConsoleBox, EmptyState, Field } from '../components/ui'
import { CL_TASKS, clEmptyProgress, type ClState, type ClTask } from '@shared/cleaner'

const EMPTY: ClState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  progress: clEmptyProgress(),
  logs: []
}

const LINK_STYLE: Record<ClState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function CleanerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<ClState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.cleaner.getState().then(setState)
    return window.cleaner.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const run = (task: ClTask): void => {
    if (!confirm(t(`cl.confirm.${task}`))) return
    void window.cleaner.run(task).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Trash2 className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.cleaner.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('cl.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`cl.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="flex items-start gap-3 border-rose-500/30 bg-rose-500/5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-400" />
        <p className="text-[12.5px] text-rose-200/90">{t('cl.warning')}</p>
      </Card>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Trash2 className="size-6" />} text={t('cl.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('cl.connTitle')} hint={t('cl.connHint')} />
            <Field label={t('cl.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.cleaner.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('cl.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.cleaner.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('cl.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.cleaner.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('cl.connecting') : t('cl.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-2', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('cl.tasksTitle')} hint={t('cl.tasksHint')} />
            {CL_TASKS.map((task) => {
              const p = state.progress[task]
              return (
                <div key={task} className="flex items-center gap-3 rounded-lg bg-black/20 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-ink">{t(`cl.task.${task}`)}</div>
                    <div className="mt-0.5 text-[11.5px] text-muted">
                      {p.running || p.done || p.failed
                        ? `${p.done} ✓ · ${p.failed} ✗${p.total ? ` / ${p.total}` : ''}${p.note ? ` · ${p.note}` : ''}`
                        : t(`cl.taskDesc.${task}`)}
                    </div>
                  </div>
                  {p.running ? (
                    <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px]" onClick={() => void window.cleaner.stop(task).then(setState)}>
                      <Square className="size-3.5" /> {t('cl.stop')}
                    </button>
                  ) : (
                    <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px] text-danger" onClick={() => run(task)}>
                      <Play className="size-3.5" /> {t('cl.run')}
                    </button>
                  )}
                </div>
              )
            })}
          </Card>

          <ConsoleBox
            title={t('cl.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.cleaner.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('cl.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('cl.logEmpty')}</span>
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
