import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Plus, Power, Siren, Send, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { HpAction, HpState } from '@shared/honeypot'

const EMPTY: HpState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: {
    webhookUrl: '',
    channels: [],
    action: 'log',
    timeoutMinutes: 60,
    whitelistUsers: [],
    whitelistRoles: [],
    ignoreAdmins: true
  },
  incidents: [],
  triggered: 0,
  actioned: 0,
  logs: []
}

const LINK_STYLE: Record<HpState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function HoneypotPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<HpState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const [channel, setChannel] = useState('')
  const [users, setUsers] = useState('')
  const [roles, setRoles] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.honeypot.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
      setUsers(s.config.whitelistUsers.join(', '))
      setRoles(s.config.whitelistRoles.join(', '))
    })
    return window.honeypot.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const parseIds = (raw: string): string[] =>
    raw
      .split(/[\s,]+/)
      .map((s) => s.replace(/[<@!#&>]/g, '').trim())
      .filter((s) => /^\d{5,25}$/.test(s))

  const addChannel = (): void => {
    if (channel.trim()) {
      void window.honeypot.addChannel(channel.trim()).then(setState)
      setChannel('')
    }
  }

  const actionOpts: { value: HpAction; label: string }[] = [
    { value: 'log', label: t('hp.action.log') },
    { value: 'delete', label: t('hp.action.delete') },
    { value: 'timeout', label: t('hp.action.timeout') },
    { value: 'kick', label: t('hp.action.kick') },
    { value: 'ban', label: t('hp.action.ban') }
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Siren className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.honeypot.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('hp.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`hp.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Siren className="size-6" />} text={t('hp.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('hp.connTitle')} hint={t('hp.connHint')} />
            <Field label={t('hp.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.honeypot.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('hp.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.honeypot.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('hp.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.honeypot.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('hp.connecting') : t('hp.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('hp.cfgTitle')} hint={t('hp.cfgHint')} />
            <Field label={t('hp.actionLabel')} hint={t('hp.actionHint')}>
              <Segmented
                value={cfg.action}
                options={actionOpts}
                onChange={(v) => void window.honeypot.setConfig({ action: v as HpAction }).then(setState)}
                wrap
              />
            </Field>
            {cfg.action === 'timeout' && (
              <Field label={t('hp.timeout')} hint={t('hp.timeoutHint')}>
                <input
                  className="input w-32"
                  type="number"
                  min={1}
                  max={40320}
                  value={cfg.timeoutMinutes}
                  onChange={(e) => void window.honeypot.setConfig({ timeoutMinutes: Number(e.target.value) || 60 }).then(setState)}
                />
              </Field>
            )}
            <Field label={t('hp.webhook')} hint={t('hp.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/… (optionnel)"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => void window.honeypot.setConfig({ webhookUrl: webhook.trim() }).then(setState)}
                />
                <button className="btn-quiet inline-flex items-center gap-2" disabled={!online} onClick={() => void window.honeypot.test()}>
                  <Send className="size-4" /> {t('hp.test')}
                </button>
              </div>
            </Field>
            <Row label={t('hp.ignoreAdmins')} hint={t('hp.ignoreAdminsHint')}>
              <Toggle on={cfg.ignoreAdmins} onChange={(v) => void window.honeypot.setConfig({ ignoreAdmins: v }).then(setState)} />
            </Row>
            <Field label={t('hp.whitelistUsers')} hint={t('hp.whitelistUsersHint')}>
              <input
                className="input"
                placeholder="123…, 456…"
                value={users}
                onChange={(e) => setUsers(e.target.value)}
                onBlur={() => void window.honeypot.setConfig({ whitelistUsers: parseIds(users) }).then(setState)}
              />
            </Field>
            <Field label={t('hp.whitelistRoles')} hint={t('hp.whitelistRolesHint')}>
              <input
                className="input"
                placeholder="123…, 456…"
                value={roles}
                onChange={(e) => setRoles(e.target.value)}
                onBlur={() => void window.honeypot.setConfig({ whitelistRoles: parseIds(roles) }).then(setState)}
              />
            </Field>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('hp.channelsTitle')} hint={t('hp.channelsHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addChannel()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addChannel}>
                <Plus className="size-4" /> {t('hp.addChannel')}
              </button>
            </div>
            {cfg.channels.length === 0 ? (
              <p className="text-[12px] text-faint">{t('hp.channelsEmpty')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cfg.channels.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                    <span className="font-mono">{id}</span>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.honeypot.removeChannel(id).then(setState)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('hp.feedTitle')} />
              <div className="flex items-center gap-3 text-[12px] text-muted">
                <span>{t('hp.statTriggered')} : <span className="font-semibold text-ink">{state.triggered}</span></span>
                <span>{t('hp.statActioned')} : <span className="font-semibold text-ink">{state.actioned}</span></span>
                {state.incidents.length > 0 && (
                  <button className="text-faint hover:text-rose-400" onClick={() => void window.honeypot.clearIncidents().then(setState)}>
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
            {state.incidents.length === 0 ? (
              <p className="text-[12px] text-faint">{t('hp.feedEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.incidents.map((ev) => (
                  <div key={ev.id} className="rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-ink">{ev.userName}</span>
                      <span className={cx('rounded px-1.5 py-0.5 text-[10.5px] font-medium', ev.ok ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300')}>
                        {ev.action}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] text-faint">{new Date(ev.at).toLocaleTimeString()}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-muted">
                      <span className="min-w-0 truncate">
                        #{ev.channelName} · {ev.guildName}
                      </span>
                      {/* A successfully deleted bait message has nothing left to open. */}
                      {ev.messageId && !(ev.action === 'delete' && ev.ok) ? (
                        <MsgLink guildId={ev.guildId} channelId={ev.channelId} messageId={ev.messageId} className="ml-auto shrink-0" />
                      ) : null}
                    </div>
                    {ev.content && <div className="mt-0.5 truncate text-[11.5px] text-faint">{ev.content}</div>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('hp.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.honeypot.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('hp.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('hp.logEmpty')}</span>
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
