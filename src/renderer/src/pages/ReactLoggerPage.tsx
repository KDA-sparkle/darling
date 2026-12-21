import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Plus, Power, Send, SmilePlus, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { RlMode, RlState } from '@shared/reactlogger'

const EMPTY: RlState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { webhookUrl: '', mode: 'all', channels: [], logRemove: false, skipBots: true },
  events: [],
  logs: []
}

const LINK_STYLE: Record<RlState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function ReactLoggerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<RlState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const [channel, setChannel] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.reactlogger.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.reactlogger.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const addChannel = (): void => {
    if (channel.trim()) {
      void window.reactlogger.addChannel(channel.trim()).then(setState)
      setChannel('')
    }
  }

  const modeOpts: { value: RlMode; label: string }[] = [
    { value: 'all', label: t('rl.mode.all') },
    { value: 'monitored', label: t('rl.mode.monitored') }
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <SmilePlus className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.reactlogger.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('rl.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`rl.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<SmilePlus className="size-6" />} text={t('rl.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('rl.connTitle')} hint={t('rl.connHint')} />
            <Field label={t('rl.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.reactlogger.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('rl.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.reactlogger.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('rl.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.reactlogger.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('rl.connecting') : t('rl.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('rl.cfgTitle')} hint={t('rl.cfgHint')} />
            <Field label={t('rl.modeLabel')} hint={t('rl.modeHint')}>
              <Segmented value={cfg.mode} options={modeOpts} onChange={(v) => void window.reactlogger.setConfig({ mode: v as RlMode }).then(setState)} />
            </Field>
            <Row label={t('rl.logRemove')} hint={t('rl.logRemoveHint')}>
              <Toggle on={cfg.logRemove} onChange={(v) => void window.reactlogger.setConfig({ logRemove: v }).then(setState)} />
            </Row>
            <Row label={t('rl.skipBots')}>
              <Toggle on={cfg.skipBots} onChange={(v) => void window.reactlogger.setConfig({ skipBots: v }).then(setState)} />
            </Row>
            <Field label={t('rl.webhook')} hint={t('rl.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/… (optionnel)"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => void window.reactlogger.setConfig({ webhookUrl: webhook.trim() }).then(setState)}
                />
                <button className="btn-quiet inline-flex items-center gap-2" disabled={!online} onClick={() => void window.reactlogger.test()}>
                  <Send className="size-4" /> {t('rl.test')}
                </button>
              </div>
            </Field>
          </Card>

          {cfg.mode === 'monitored' && (
            <Card className="space-y-3">
              <SectionTitle title={t('rl.channelsTitle')} hint={t('rl.channelsHint')} />
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  placeholder="1234567890123456789"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addChannel()}
                />
                <button className="btn-quiet inline-flex items-center gap-2" onClick={addChannel}>
                  <Plus className="size-4" /> {t('rl.addChannel')}
                </button>
              </div>
              {cfg.channels.length === 0 ? (
                <p className="text-[12px] text-faint">{t('rl.channelsEmpty')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {cfg.channels.map((id) => (
                    <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                      <span className="font-mono">{id}</span>
                      <button className="text-faint hover:text-rose-400" onClick={() => void window.reactlogger.removeChannel(id).then(setState)}>
                        <X className="size-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('rl.feedTitle')} />
              {state.events.length > 0 && (
                <button className="text-faint hover:text-rose-400" onClick={() => void window.reactlogger.clearFeed().then(setState)}>
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            {state.events.length === 0 ? (
              <p className="text-[12px] text-faint">{t('rl.feedEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.events.map((ev) => (
                  <div key={ev.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <span className="shrink-0 text-[16px]">{ev.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">
                        {ev.userName} <span className={cx('text-[11px]', ev.removed ? 'text-rose-300' : 'text-emerald-300')}>{ev.removed ? t('rl.removed') : t('rl.added')}</span>
                      </div>
                      <div className="truncate text-[11.5px] text-muted">
                        #{ev.channelName} · {ev.guildName}
                      </div>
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
            title={t('rl.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.reactlogger.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('rl.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('rl.logEmpty')}</span>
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
