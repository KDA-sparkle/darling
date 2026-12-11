import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { MessageSquareText, Power, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { AFK_DEFAULT_CONFIG, type AfkConfig, type AfkState, type AfkStatus } from '@shared/afk'

const EMPTY: AfkState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...AFK_DEFAULT_CONFIG },
  repliedCount: 0,
  logs: []
}

const LINK_STYLE: Record<AfkState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const STATUSES: AfkStatus[] = ['online', 'idle', 'dnd', 'invisible']

export function AfkPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<AfkState>(EMPTY)
  const [newResp, setNewResp] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.afk.getState().then(setState)
    return window.afk.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (p: Partial<AfkConfig>): void => {
    void window.afk.setConfig(p).then(setState)
  }

  const addResp = (): void => {
    const v = newResp.trim()
    if (!v) return
    patch({ responses: [...c.responses, v] })
    setNewResp('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <MessageSquareText className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.afk.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('afk.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`afk.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<MessageSquareText className="size-6" />} text={t('afk.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('afk.connTitle')} hint={t('afk.connHint')} />
            <Field label={t('afk.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.afk.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('afk.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.afk.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('afk.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.afk.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('afk.connecting') : t('afk.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('afk.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('afk.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.afk.setEnabled(v).then(setState)} label={t('afk.master')} />
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('afk.cfgTitle')} hint={t('afk.cfgHint')} />
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.dmOnly} onChange={(v) => patch({ dmOnly: v })} /> {t('afk.dmOnly')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.webhookEnabled} onChange={(v) => patch({ webhookEnabled: v })} /> {t('afk.webhook')}
              </label>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('afk.cooldown')}>
                <input className="input" type="number" min={0} value={c.cooldownMinutes} onChange={(e) => patch({ cooldownMinutes: Math.max(0, Number(e.target.value) || 0) })} />
              </Field>
              <Field label={t('afk.deleteAfter')}>
                <input className="input" type="number" min={0} value={c.deleteAfterMinutes} onChange={(e) => patch({ deleteAfterMinutes: Math.max(0, Number(e.target.value) || 0) })} />
              </Field>
              <Field label={t('afk.afkStatus')}>
                <select className="input" value={c.afkStatus} onChange={(e) => patch({ afkStatus: e.target.value as AfkStatus })}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`afk.status.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('afk.returnStatus')}>
                <select className="input" value={c.returnStatus} onChange={(e) => patch({ returnStatus: e.target.value as AfkStatus })}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`afk.status.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={t('afk.subtext')}>
              <input className="input" value={c.subtext} onChange={(e) => patch({ subtext: e.target.value })} />
            </Field>
            {c.webhookEnabled && (
              <Field label={t('afk.webhookUrl')}>
                <input className="input" placeholder="https://discord.com/api/webhooks/..." value={c.webhookUrl} onChange={(e) => patch({ webhookUrl: e.target.value.trim() })} />
              </Field>
            )}
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('afk.responses')} hint={t('afk.responsesHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder={t('afk.newResponse')}
                value={newResp}
                onChange={(e) => setNewResp(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addResp()}
              />
              <button className="btn-primary inline-flex items-center gap-1" disabled={!newResp.trim()} onClick={addResp}>
                <Plus className="size-4" /> {t('afk.add')}
              </button>
            </div>
            <div className="space-y-1">
              {c.responses.map((r, i) => (
                <div key={i} className="group flex items-center gap-2 py-1 text-[13px]">
                  <span className="truncate text-ink">{r}</span>
                  <button
                    className="btn-ghost ml-auto !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100"
                    onClick={() => patch({ responses: c.responses.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <ConsoleBox
            title={`${t('afk.log')} · ${state.repliedCount}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.afk.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('afk.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('afk.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(!l.replied && 'text-faint')}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  <b className="text-ink">{l.author}</b>: {l.content} {l.replied ? '✓' : '·'}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
