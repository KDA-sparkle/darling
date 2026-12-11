import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Contact, Power, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { AfState } from '@shared/autofriend'

const EMPTY: AfState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  message: '',
  accepted: 0,
  logs: []
}

const LINK_STYLE: Record<AfState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function AutoFriendPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<AfState>(EMPTY)
  const [msg, setMsg] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.autofriend.getState().then((s) => {
      setState(s)
      setMsg(s.message)
    })
    return window.autofriend.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Contact className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.autofriend.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('af.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`af.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Contact className="size-6" />} text={t('af.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('af.connTitle')} hint={t('af.connHint')} />
            <Field label={t('af.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.autofriend.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('af.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.autofriend.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('af.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.autofriend.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('af.connecting') : t('af.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('af.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('af.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.autofriend.setEnabled(v).then(setState)} label={t('af.master')} />
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('af.msgTitle')} hint={t('af.msgHint')} />
            <textarea
              className="input min-h-[80px] resize-y"
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              onBlur={() => void window.autofriend.setMessage(msg).then(setState)}
            />
            <div className="text-[12px] text-muted">{t('af.accepted')}: <b className="text-ink">{state.accepted}</b></div>
          </Card>

          <ConsoleBox
            title={t('af.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.autofriend.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('af.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('af.logEmpty')}</span>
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
