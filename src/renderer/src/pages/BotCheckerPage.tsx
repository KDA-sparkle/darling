import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Bot, Power, Search, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { BcState } from '@shared/botchecker'

const EMPTY: BcState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  guildId: null,
  bots: [],
  scanning: false,
  logs: []
}

const LINK_STYLE: Record<BcState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function BotCheckerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<BcState>(EMPTY)
  const [guild, setGuild] = useState('')
  const [query, setQuery] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.botchecker.getState().then(setState)
    return window.botchecker.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const filtered = state.bots.filter((b) => {
    const q = query.trim().toLowerCase()
    return !q || b.name.toLowerCase().includes(q) || b.id.includes(q)
  })

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Bot className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.botchecker.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('bc.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`bc.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Bot className="size-6" />} text={t('bc.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('bc.connTitle')} hint={t('bc.connHint')} />
            <Field label={t('bc.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.botchecker.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('bc.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.botchecker.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('bc.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.botchecker.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('bc.connecting') : t('bc.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('bc.scanTitle')} hint={t('bc.scanHint')} />
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label={t('bc.guild')}>
                <select className="input" value={guild} onChange={(e) => setGuild(e.target.value)}>
                  <option value="">{t('bc.guildPlaceholder')}</option>
                  {state.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex items-end">
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!guild || state.scanning}
                  onClick={() => void window.botchecker.scan(guild)}
                >
                  <Search className="size-4" /> {state.scanning ? t('bc.scanning') : t('bc.scan')}
                </button>
              </div>
            </div>
          </Card>

          {state.bots.length > 0 && (
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <SectionTitle title={t('bc.resultsTitle', { n: String(state.bots.length) })} />
                <input className="input max-w-[220px]" placeholder={t('bc.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="space-y-2">
                {filtered.map((b) => (
                  <div key={b.id} className="flex items-start gap-3 rounded-lg border border-line/10 bg-base/40 p-3">
                    <img src={b.avatar ?? ''} alt="" className="size-10 shrink-0 rounded-full bg-raised" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13.5px] font-semibold text-ink">{b.name}</span>
                        {b.isAdmin && <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 ring-1 ring-rose-400/30">{t('bc.admin')}</span>}
                      </div>
                      <div className="text-[11.5px] text-faint">{b.id}</div>
                      <div className="mt-1 text-[11.5px] text-muted">
                        {t('bc.topRole')}: {b.topRole} · {b.status}
                        {b.createdAt ? ` · ${t('bc.created')} ${b.createdAt}` : ''}
                      </div>
                      {b.permissions.length > 0 && <div className="mt-1 text-[11px] text-faint">{b.permissions.join(' · ')}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <ConsoleBox
            title={t('bc.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.botchecker.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('bc.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('bc.logEmpty')}</span>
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
