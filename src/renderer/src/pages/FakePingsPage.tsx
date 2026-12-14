import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Bell, Power, Send, Trash2, AlertTriangle } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { FpState } from '@shared/fakepings'

const EMPTY: FpState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  logs: []
}

const LINK_STYLE: Record<FpState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function FakePingsPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<FpState>(EMPTY)
  const [channel, setChannel] = useState('')
  const [amount, setAmount] = useState('1')
  const [busy, setBusy] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.fakepings.getState().then(setState)
    return window.fakepings.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const send = async (): Promise<void> => {
    setBusy(true)
    await window.fakepings.send(channel.trim(), Number(amount) || 1)
    setBusy(false)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Bell className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.fakepings.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('fp.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`fp.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="flex items-start gap-3 border-amber-500/30 bg-amber-500/5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
        <p className="text-[12.5px] text-amber-200/90">{t('fp.warning')}</p>
      </Card>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Bell className="size-6" />} text={t('fp.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('fp.connTitle')} hint={t('fp.connHint')} />
            <Field label={t('fp.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.fakepings.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('fp.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.fakepings.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('fp.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.fakepings.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('fp.connecting') : t('fp.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('fp.sendTitle')} hint={t('fp.sendHint')} />
            <div className="grid grid-cols-[1fr_120px] gap-3">
              <Field label={t('fp.channelId')}>
                <input className="input" placeholder="1234567890123456789" inputMode="numeric" value={channel} onChange={(e) => setChannel(e.target.value.trim())} />
              </Field>
              <Field label={t('fp.amount')}>
                <input className="input" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            </div>
            <button className="btn-primary inline-flex items-center gap-2" disabled={busy || !channel.trim()} onClick={send}>
              <Send className="size-4" /> {t('fp.send')}
            </button>
          </Card>

          <ConsoleBox
            title={t('fp.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.fakepings.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('fp.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('fp.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div
                  key={i}
                  className={cx('flex items-center gap-1.5', l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                    {l.text}
                  </span>
                  {l.messageId ? (
                    <MsgLink guildId={l.guildId} channelId={l.channelId} messageId={l.messageId} className="shrink-0 text-[11px]" />
                  ) : null}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
