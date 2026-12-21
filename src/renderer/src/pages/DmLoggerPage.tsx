import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Inbox, Power, Send, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { DlState } from '@shared/dmlogger'

const EMPTY: DlState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { webhookUrl: '', logReceived: true, logDeleted: true, logEdited: true, logSelf: false, skipBots: true },
  logged: 0,
  logs: []
}

const LINK_STYLE: Record<DlState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function DmLoggerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<DlState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.dmlogger.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.dmlogger.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<DlState['config']>): void => void window.dmlogger.setConfig(patch).then(setState)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Inbox className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.dmlogger.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('dl.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`dl.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Inbox className="size-6" />} text={t('dl.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('dl.connTitle')} hint={t('dl.connHint')} />
            <Field label={t('dl.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.dmlogger.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('dl.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dmlogger.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('dl.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.dmlogger.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('dl.connecting') : t('dl.connect')}
                </button>
              )}
              <span className="text-[12px] text-muted">{t('dl.loggedStat', { n: state.logged })}</span>
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('dl.cfgTitle')} hint={t('dl.cfgHint')} />
            <Field label={t('dl.webhook')} hint={t('dl.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/…"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => setCfg({ webhookUrl: webhook.trim() })}
                />
                <button
                  className="btn-quiet inline-flex items-center gap-2"
                  disabled={!online}
                  onClick={() => void window.dmlogger.test()}
                >
                  <Send className="size-4" /> {t('dl.test')}
                </button>
              </div>
            </Field>
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('dl.logReceived')}>
                <Toggle on={cfg.logReceived} onChange={(v) => setCfg({ logReceived: v })} />
              </Row>
              <Row label={t('dl.logDeleted')}>
                <Toggle on={cfg.logDeleted} onChange={(v) => setCfg({ logDeleted: v })} />
              </Row>
              <Row label={t('dl.logEdited')}>
                <Toggle on={cfg.logEdited} onChange={(v) => setCfg({ logEdited: v })} />
              </Row>
              <Row label={t('dl.logSelf')}>
                <Toggle on={cfg.logSelf} onChange={(v) => setCfg({ logSelf: v })} />
              </Row>
              <Row label={t('dl.skipBots')}>
                <Toggle on={cfg.skipBots} onChange={(v) => setCfg({ skipBots: v })} />
              </Row>
            </div>
          </Card>

          <ConsoleBox
            title={t('dl.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.dmlogger.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('dl.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('dl.logEmpty')}</span>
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
