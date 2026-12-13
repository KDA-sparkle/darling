import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Power, RefreshCw, Rss, Send, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { SavKind, SavState } from '@shared/serveractivity'

const EMPTY: SavState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  config: {
    serverId: '',
    webhookUrl: '',
    trackJoins: true,
    trackLeaves: true,
    trackBans: true,
    trackMessages: false,
    trackChannels: true,
    trackRoles: true
  },
  events: [],
  logs: []
}

const LINK_STYLE: Record<SavState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const KIND_COLOR: Record<SavKind, string> = {
  join: 'text-emerald-300',
  leave: 'text-amber-300',
  ban: 'text-rose-300',
  message: 'text-indigo-300',
  edit: 'text-amber-300',
  delete: 'text-rose-300',
  channel: 'text-sky-300',
  role: 'text-pink-300'
}

export function ServerActivityPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SavState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.serveractivity.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.serveractivity.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Rss className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.serveractivity.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sav.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`sav.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Rss className="size-6" />} text={t('sav.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('sav.connTitle')} hint={t('sav.connHint')} />
            <Field label={t('sav.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.serveractivity.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('sav.accountPlaceholder')}</option>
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
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.serveractivity.disconnect().then(setState)}>
                    <Power className="size-4" /> {t('sav.disconnect')}
                  </button>
                  <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.serveractivity.refresh().then(setState)}>
                    <RefreshCw className="size-4" /> {t('sav.refresh')}
                  </button>
                </>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.serveractivity.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('sav.connecting') : t('sav.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-1">
            <SectionTitle title={t('sav.cfgTitle')} hint={t('sav.cfgHint')} />
            <Field label={t('sav.server')} hint={t('sav.serverHint')}>
              <select className="input" value={cfg.serverId} onChange={(e) => void window.serveractivity.setConfig({ serverId: e.target.value }).then(setState)}>
                <option value="">{t('sav.serverPlaceholder')}</option>
                {state.guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
            <Row label={t('sav.trackJoins')}>
              <Toggle on={cfg.trackJoins} onChange={(v) => void window.serveractivity.setConfig({ trackJoins: v }).then(setState)} />
            </Row>
            <Row label={t('sav.trackLeaves')}>
              <Toggle on={cfg.trackLeaves} onChange={(v) => void window.serveractivity.setConfig({ trackLeaves: v }).then(setState)} />
            </Row>
            <Row label={t('sav.trackBans')}>
              <Toggle on={cfg.trackBans} onChange={(v) => void window.serveractivity.setConfig({ trackBans: v }).then(setState)} />
            </Row>
            <Row label={t('sav.trackMessages')} hint={t('sav.trackMessagesHint')}>
              <Toggle on={cfg.trackMessages} onChange={(v) => void window.serveractivity.setConfig({ trackMessages: v }).then(setState)} />
            </Row>
            <Row label={t('sav.trackChannels')}>
              <Toggle on={cfg.trackChannels} onChange={(v) => void window.serveractivity.setConfig({ trackChannels: v }).then(setState)} />
            </Row>
            <Row label={t('sav.trackRoles')}>
              <Toggle on={cfg.trackRoles} onChange={(v) => void window.serveractivity.setConfig({ trackRoles: v }).then(setState)} />
            </Row>
            <Field label={t('sav.webhook')} hint={t('sav.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/… (optionnel)"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => void window.serveractivity.setConfig({ webhookUrl: webhook.trim() }).then(setState)}
                />
                <button className="btn-quiet inline-flex items-center gap-2" disabled={!online} onClick={() => void window.serveractivity.test()}>
                  <Send className="size-4" /> {t('sav.test')}
                </button>
              </div>
            </Field>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('sav.feedTitle')} />
              {state.events.length > 0 && (
                <button className="text-faint hover:text-rose-400" onClick={() => void window.serveractivity.clearFeed().then(setState)}>
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            {state.events.length === 0 ? (
              <p className="text-[12px] text-faint">{t('sav.feedEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.events.map((ev) => (
                  <div key={ev.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <span className={cx('shrink-0 text-[11px] font-semibold uppercase', KIND_COLOR[ev.kind])}>{t(`sav.kind.${ev.kind}`)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{ev.actor}</div>
                      <div className="truncate text-[11.5px] text-muted">{ev.detail}</div>
                    </div>
                    {ev.messageId ? (
                      <MsgLink guildId={ev.guildId} channelId={ev.channelId} messageId={ev.messageId} className="shrink-0 text-[11px]" />
                    ) : null}
                    <span className="shrink-0 text-[11px] text-faint">{new Date(ev.at).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('sav.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.serveractivity.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('sav.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('sav.logEmpty')}</span>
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
