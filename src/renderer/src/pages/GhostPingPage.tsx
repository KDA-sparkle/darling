import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Ghost, Power, Send, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { GpState } from '@shared/ghostping'

const EMPTY: GpState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: {
    webhookUrl: '',
    directMentions: true,
    roleMentions: true,
    everyoneMentions: false,
    deletedDms: true,
    mentionMe: true
  },
  caught: 0,
  logs: []
}

const LINK_STYLE: Record<GpState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function GhostPingPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GpState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.ghostping.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.ghostping.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<GpState['config']>): void => void window.ghostping.setConfig(patch).then(setState)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Ghost className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.ghostping.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gp.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`gp.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Ghost className="size-6" />} text={t('gp.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('gp.connTitle')} hint={t('gp.connHint')} />
            <Field label={t('gp.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.ghostping.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('gp.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.ghostping.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('gp.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.ghostping.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('gp.connecting') : t('gp.connect')}
                </button>
              )}
              <span className="text-[12px] text-muted">{t('gp.caughtStat', { n: state.caught })}</span>
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('gp.cfgTitle')} hint={t('gp.cfgHint')} />
            <Field label={t('gp.webhook')} hint={t('gp.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/…"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => setCfg({ webhookUrl: webhook.trim() })}
                />
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.ghostping.test()}>
                  <Send className="size-4" /> {t('gp.test')}
                </button>
              </div>
            </Field>
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('gp.directMentions')}>
                <Toggle on={cfg.directMentions} onChange={(v) => setCfg({ directMentions: v })} />
              </Row>
              <Row label={t('gp.roleMentions')}>
                <Toggle on={cfg.roleMentions} onChange={(v) => setCfg({ roleMentions: v })} />
              </Row>
              <Row label={t('gp.mentionMe')}>
                <Toggle on={cfg.mentionMe} onChange={(v) => setCfg({ mentionMe: v })} />
              </Row>
              <Row label={t('gp.everyoneMentions')}>
                <Toggle on={cfg.everyoneMentions} onChange={(v) => setCfg({ everyoneMentions: v })} />
              </Row>
              <Row label={t('gp.deletedDms')}>
                <Toggle on={cfg.deletedDms} onChange={(v) => setCfg({ deletedDms: v })} />
              </Row>
            </div>
          </Card>

          <ConsoleBox
            title={t('gp.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.ghostping.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('gp.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('gp.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  {l.text}
                  {l.messageId ? (
                    <>
                      {' '}
                      <MsgLink guildId={l.guildId} channelId={l.channelId} messageId={l.messageId} className="text-[11px]" />
                    </>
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
