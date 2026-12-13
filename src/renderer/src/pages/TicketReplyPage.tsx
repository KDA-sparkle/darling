import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Ticket, Power } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { TR_DEFAULT_CONFIG, type TrConfig, type TrState } from '@shared/ticketreply'

const EMPTY: TrState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...TR_DEFAULT_CONFIG },
  guilds: [],
  repliedCount: 0,
  logs: []
}

const LINK_STYLE: Record<TrState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function TicketReplyPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<TrState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.ticketreply.getState().then(setState)
    return window.ticketreply.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<TrConfig>): void => {
    void window.ticketreply.setConfig(x).then(setState)
  }
  const toggleServer = (id: string): void => {
    const next = c.servers.includes(id) ? c.servers.filter((s) => s !== id) : [...c.servers, id]
    patch({ servers: next })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Ticket className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.ticketreply.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('tr.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`tr.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Ticket className="size-6" />} text={t('tr.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('tr.connTitle')} hint={t('tr.connHint')} />
            <Field label={t('tr.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.ticketreply.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('tr.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.ticketreply.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('tr.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.ticketreply.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('tr.connecting') : t('tr.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('tr.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('tr.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.ticketreply.setEnabled(v).then(setState)} label={t('tr.master')} />
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('tr.cfgTitle')} hint={t('tr.cfgHint')} />
            <Field label={t('tr.message')}>
              <textarea
                className="input min-h-[64px] resize-y"
                value={c.message}
                placeholder={t('tr.messagePh')}
                onChange={(e) => patch({ message: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Field label={t('tr.nameContains')} hint={t('tr.nameContainsHint')}>
                <input className="input" value={c.nameContains} placeholder="ticket" onChange={(e) => patch({ nameContains: e.target.value })} />
              </Field>
              <Field label={t('tr.parentId')} hint={t('tr.parentIdHint')}>
                <input className="input" value={c.parentId} placeholder={t('tr.parentIdPh')} onChange={(e) => patch({ parentId: e.target.value.replace(/\D/g, '') })} />
              </Field>
              <Field label={t('tr.typing')} hint={t('tr.typingHint')}>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={30}
                  value={c.typingSeconds}
                  onChange={(e) => patch({ typingSeconds: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })}
                />
              </Field>
            </div>
            <Field label={t('tr.servers')} hint={t('tr.serversHint')}>
              {!online ? (
                <p className="text-[12px] text-faint">{t('tr.serversOffline')}</p>
              ) : state.guilds.length === 0 ? (
                <p className="text-[12px] text-faint">{t('tr.serversNone')}</p>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                  {state.guilds.map((gl) => (
                    <label key={gl.id} className="flex items-center gap-2.5 py-1 text-[13px] text-ink">
                      <Toggle on={c.servers.includes(gl.id)} onChange={() => toggleServer(gl.id)} />
                      <span className="truncate">{gl.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </Field>
          </Card>

          <ConsoleBox
            title={`${t('tr.log')} · ${state.repliedCount}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.ticketreply.clearLog().then(setState)}>
                {t('tr.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('tr.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  <b className="text-ink">{l.guild}</b> · #{l.channel}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
