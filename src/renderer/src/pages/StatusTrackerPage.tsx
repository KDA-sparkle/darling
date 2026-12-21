import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Plus, Power, Radar, Send, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Toggle } from '../components/ui'
import type { StState } from '@shared/statustracker'

const EMPTY: StState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { webhookUrl: '', targets: [], trackActivities: true, verbose: false },
  events: [],
  logs: []
}

const LINK_STYLE: Record<StState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const STATUS_COLOR: Record<string, string> = {
  online: 'text-emerald-300',
  idle: 'text-amber-300',
  dnd: 'text-rose-300',
  offline: 'text-zinc-400'
}

export function StatusTrackerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<StState>(EMPTY)
  const [webhook, setWebhook] = useState('')
  const [target, setTarget] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.statustracker.getState().then((s) => {
      setState(s)
      setWebhook(s.config.webhookUrl)
    })
    return window.statustracker.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const addTarget = (): void => {
    if (target.trim()) {
      void window.statustracker.addTarget(target.trim()).then(setState)
      setTarget('')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Radar className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.statustracker.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('stk.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`stk.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Radar className="size-6" />} text={t('stk.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('stk.connTitle')} hint={t('stk.connHint')} />
            <Field label={t('stk.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.statustracker.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('stk.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.statustracker.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('stk.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.statustracker.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('stk.connecting') : t('stk.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('stk.cfgTitle')} hint={t('stk.cfgHint')} />
            <Field label={t('stk.webhook')} hint={t('stk.webhookHint')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  type="password"
                  placeholder="https://discord.com/api/webhooks/… (optionnel)"
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  onBlur={() => void window.statustracker.setConfig({ webhookUrl: webhook.trim() }).then(setState)}
                />
                <button className="btn-quiet inline-flex items-center gap-2" disabled={!online} onClick={() => void window.statustracker.test()}>
                  <Send className="size-4" /> {t('stk.test')}
                </button>
              </div>
            </Field>
            <label className="flex items-center gap-2 text-[13px] text-soft">
              <Toggle on={cfg.verbose} onChange={(v) => void window.statustracker.setConfig({ verbose: v }).then(setState)} />
              {t('stk.verbose')}
            </label>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('stk.targetsTitle')} hint={t('stk.targetsHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTarget()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addTarget}>
                <Plus className="size-4" /> {t('stk.addTarget')}
              </button>
            </div>
            {cfg.targets.length === 0 ? (
              <p className="text-[12px] text-faint">{t('stk.targetsEmpty')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cfg.targets.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                    <span className="font-mono">{id}</span>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.statustracker.removeTarget(id).then(setState)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('stk.feedTitle')} />
            {state.events.length === 0 ? (
              <p className="text-[12px] text-faint">{t('stk.feedEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.events.map((ev) => (
                  <div key={ev.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    {ev.avatarUrl ? <img src={ev.avatarUrl} className="size-8 rounded-full" /> : <div className="size-8 rounded-full bg-raised" />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{ev.userName}</div>
                      <div className="text-[11.5px] text-muted">
                        {ev.oldStatus} → <span className={STATUS_COLOR[ev.newStatus] ?? 'text-ink'}>{ev.newStatus}</span>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-faint">{new Date(ev.at).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('stk.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.statustracker.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('stk.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('stk.logEmpty')}</span>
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
