import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Plus, Power, ScrollText, Send, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { MlState } from '@shared/msglogger'

const EMPTY: MlState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { webhookUrl: '', logDeleted: true, logEdited: true, logBulk: true, includeDms: false, skipBots: true, verbose: false },
  servers: [],
  logged: 0,
  logs: []
}

const LINK_STYLE: Record<MlState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function MsgLoggerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<MlState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const [server, setServer] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.msglogger.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.msglogger.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<MlState['config']>): void => void window.msglogger.setConfig(patch).then(setState)

  const addServer = (): void => {
    if (server.trim()) {
      void window.msglogger.addServer(server.trim()).then(setState)
      setServer('')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ScrollText className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.msglogger.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ml.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ml.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<ScrollText className="size-6" />} text={t('ml.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('ml.connTitle')} hint={t('ml.connHint')} />
            <Field label={t('ml.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.msglogger.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('ml.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.msglogger.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('ml.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.msglogger.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('ml.connecting') : t('ml.connect')}
                </button>
              )}
              <span className="text-[12px] text-muted">{t('ml.loggedStat', { n: state.logged })}</span>
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('ml.cfgTitle')} hint={t('ml.cfgHint')} />
            <Field label={t('ml.webhook')} hint={t('ml.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/…"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => setCfg({ webhookUrl: webhook.trim() })}
                />
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.msglogger.test()}>
                  <Send className="size-4" /> {t('ml.test')}
                </button>
              </div>
            </Field>
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('ml.logDeleted')}>
                <Toggle on={cfg.logDeleted} onChange={(v) => setCfg({ logDeleted: v })} />
              </Row>
              <Row label={t('ml.logEdited')}>
                <Toggle on={cfg.logEdited} onChange={(v) => setCfg({ logEdited: v })} />
              </Row>
              <Row label={t('ml.logBulk')}>
                <Toggle on={cfg.logBulk} onChange={(v) => setCfg({ logBulk: v })} />
              </Row>
              <Row label={t('ml.includeDms')}>
                <Toggle on={cfg.includeDms} onChange={(v) => setCfg({ includeDms: v })} />
              </Row>
              <Row label={t('ml.skipBots')} hint={t('ml.skipBotsHint')}>
                <Toggle on={cfg.skipBots} onChange={(v) => setCfg({ skipBots: v })} />
              </Row>
              <Row label={t('ml.verbose')}>
                <Toggle on={cfg.verbose} onChange={(v) => setCfg({ verbose: v })} />
              </Row>
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('ml.serversTitle')} hint={t('ml.serversHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                value={server}
                onChange={(e) => setServer(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addServer()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addServer}>
                <Plus className="size-4" /> {t('ml.addServer')}
              </button>
            </div>
            {state.servers.length === 0 ? (
              <p className="text-[12px] text-faint">{t('ml.serversEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.servers.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{s.name}</div>
                      <div className="font-mono text-[11px] text-faint">{s.id}</div>
                    </div>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.msglogger.removeServer(s.id).then(setState)}>
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('ml.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.msglogger.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('ml.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('ml.logEmpty')}</span>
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
