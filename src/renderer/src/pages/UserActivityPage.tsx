import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Footprints, Plus, Power, Send, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import type { UatKind, UatState } from '@shared/useractivity'

const EMPTY: UatState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: {
    webhookUrl: '',
    targets: [],
    excludeServers: [],
    trackMessages: true,
    trackEdits: true,
    trackDeletes: true,
    trackReactions: false,
    trackVoice: true
  },
  events: [],
  logs: []
}

const LINK_STYLE: Record<UatState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const KIND_COLOR: Record<UatKind, string> = {
  message: 'text-indigo-300',
  edit: 'text-amber-300',
  delete: 'text-rose-300',
  reaction: 'text-pink-300',
  voice: 'text-emerald-300'
}

export function UserActivityPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<UatState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const [target, setTarget] = useState('')
  const [exclude, setExclude] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.useractivity.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
      setExclude(s.config.excludeServers.join(', '))
    })
    return window.useractivity.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const parseIds = (raw: string): string[] =>
    raw
      .split(/[\s,]+/)
      .map((s) => s.replace(/[<@!#&>]/g, '').trim())
      .filter((s) => /^\d{5,25}$/.test(s))

  const addTarget = (): void => {
    if (target.trim()) {
      void window.useractivity.addTarget(target.trim()).then(setState)
      setTarget('')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Footprints className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.useractivity.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('uat.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`uat.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Footprints className="size-6" />} text={t('uat.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('uat.connTitle')} hint={t('uat.connHint')} />
            <Field label={t('uat.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.useractivity.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('uat.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.useractivity.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('uat.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.useractivity.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('uat.connecting') : t('uat.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('uat.targetsTitle')} hint={t('uat.targetsHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTarget()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addTarget}>
                <Plus className="size-4" /> {t('uat.addTarget')}
              </button>
            </div>
            {cfg.targets.length === 0 ? (
              <p className="text-[12px] text-faint">{t('uat.targetsEmpty')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cfg.targets.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                    <span className="font-mono">{id}</span>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.useractivity.removeTarget(id).then(setState)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-1">
            <SectionTitle title={t('uat.cfgTitle')} hint={t('uat.cfgHint')} />
            <Row label={t('uat.trackMessages')}>
              <Toggle on={cfg.trackMessages} onChange={(v) => void window.useractivity.setConfig({ trackMessages: v }).then(setState)} />
            </Row>
            <Row label={t('uat.trackEdits')}>
              <Toggle on={cfg.trackEdits} onChange={(v) => void window.useractivity.setConfig({ trackEdits: v }).then(setState)} />
            </Row>
            <Row label={t('uat.trackDeletes')}>
              <Toggle on={cfg.trackDeletes} onChange={(v) => void window.useractivity.setConfig({ trackDeletes: v }).then(setState)} />
            </Row>
            <Row label={t('uat.trackReactions')}>
              <Toggle on={cfg.trackReactions} onChange={(v) => void window.useractivity.setConfig({ trackReactions: v }).then(setState)} />
            </Row>
            <Row label={t('uat.trackVoice')}>
              <Toggle on={cfg.trackVoice} onChange={(v) => void window.useractivity.setConfig({ trackVoice: v }).then(setState)} />
            </Row>
            <Field label={t('uat.exclude')} hint={t('uat.excludeHint')}>
              <input
                className="input"
                placeholder="123…, 456…"
                value={exclude}
                onChange={(e) => setExclude(e.target.value)}
                onBlur={() => void window.useractivity.setConfig({ excludeServers: parseIds(exclude) }).then(setState)}
              />
            </Field>
            <Field label={t('uat.webhook')} hint={t('uat.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/… (optionnel)"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => void window.useractivity.setConfig({ webhookUrl: webhook.trim() }).then(setState)}
                />
                <button className="btn-quiet inline-flex items-center gap-2" disabled={!online} onClick={() => void window.useractivity.test()}>
                  <Send className="size-4" /> {t('uat.test')}
                </button>
              </div>
            </Field>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('uat.feedTitle')} />
              {state.events.length > 0 && (
                <button className="text-faint hover:text-rose-400" onClick={() => void window.useractivity.clearFeed().then(setState)}>
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            {state.events.length === 0 ? (
              <p className="text-[12px] text-faint">{t('uat.feedEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.events.map((ev) => (
                  <div key={ev.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <span className={cx('shrink-0 text-[11px] font-semibold uppercase', KIND_COLOR[ev.kind])}>{t(`uat.kind.${ev.kind}`)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{ev.userName}</div>
                      <div className="truncate text-[11.5px] text-muted">
                        {ev.detail} · {ev.guildName}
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
            title={t('uat.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.useractivity.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('uat.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('uat.logEmpty')}</span>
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
