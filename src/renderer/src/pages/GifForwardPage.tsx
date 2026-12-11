import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Film, Plus, Power, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import type { GfState } from '@shared/gifforward'

const EMPTY: GfState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { enabled: true, forwardChannelId: '', includeAttachments: true, includeSource: true, ignoredChannelIds: [] },
  forwarded: 0,
  logs: []
}

const LINK_STYLE: Record<GfState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function GifForwardPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GfState>(EMPTY)
  const [channel, setChannel] = useState('')
  const [ignore, setIgnore] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.gifforward.getState().then((s) => {
      setState(s)
      setChannel(s.config.forwardChannelId)
    })
    return window.gifforward.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<GfState['config']>): void => void window.gifforward.setConfig(patch).then(setState)

  const addIgnore = (): void => {
    const id = ignore.trim()
    if (!id) return
    void window.gifforward.addIgnore(id).then(setState)
    setIgnore('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Film className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.gifforward.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gf.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`gf.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Film className="size-6" />} text={t('gf.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('gf.connTitle')} hint={t('gf.connHint')} />
            <Field label={t('gf.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.gifforward.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('gf.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.gifforward.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('gf.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.gifforward.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('gf.connecting') : t('gf.connect')}
                </button>
              )}
              <span className="text-[12px] text-muted">{t('gf.forwardedStat', { n: state.forwarded })}</span>
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('gf.cfgTitle')} hint={t('gf.cfgHint')} />
            <Row label={t('gf.enabled')}>
              <Toggle on={cfg.enabled} onChange={(v) => setCfg({ enabled: v })} />
            </Row>
            <Field label={t('gf.channel')} hint={t('gf.channelHint')}>
              <input
                className="input"
                placeholder="1234567890123456789"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                onBlur={() => setCfg({ forwardChannelId: channel.trim() })}
              />
            </Field>
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('gf.includeAttachments')}>
                <Toggle on={cfg.includeAttachments} onChange={(v) => setCfg({ includeAttachments: v })} />
              </Row>
              <Row label={t('gf.includeSource')}>
                <Toggle on={cfg.includeSource} onChange={(v) => setCfg({ includeSource: v })} />
              </Row>
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('gf.ignoreTitle')} hint={t('gf.ignoreHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder={t('gf.ignorePlaceholder')}
                value={ignore}
                onChange={(e) => setIgnore(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addIgnore()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addIgnore}>
                <Plus className="size-4" /> {t('gf.addIgnore')}
              </button>
            </div>
            {cfg.ignoredChannelIds.length === 0 ? (
              <p className="text-[12px] text-faint">{t('gf.ignoreEmpty')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cfg.ignoredChannelIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                    <span className="font-mono">{id}</span>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.gifforward.removeIgnore(id).then(setState)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('gf.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.gifforward.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('gf.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('gf.logEmpty')}</span>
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
