import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Power, ShieldAlert, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import type { SdState } from '@shared/scamdetector'

const EMPTY: SdState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { enabled: true, minChannels: 3, windowSeconds: 15, minAttachments: 4, autoBlock: true, autoDelete: true, autoKick: false, autoBan: false },
  stats: { scanned: 0, caught: 0, deleted: 0, blocked: 0, kicked: 0, banned: 0 },
  incidents: [],
  logs: []
}

const LINK_STYLE: Record<SdState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function ScamDetectorPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SdState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.scamdetector.getState().then(setState)
    return window.scamdetector.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const st = state.stats
  const setCfg = (patch: Partial<SdState['config']>): void => void window.scamdetector.setConfig(patch).then(setState)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ShieldAlert className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.scamdetector.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sd.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`sd.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldAlert className="size-6" />} text={t('sd.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('sd.connTitle')} hint={t('sd.connHint')} />
            <Field label={t('sd.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.scamdetector.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('sd.accountPlaceholder')}</option>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                    {a.username ? ` (${a.username})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
              <span>{t('sd.statScanned', { n: st.scanned })}</span>
              <span className="text-rose-300">{t('sd.statCaught', { n: st.caught })}</span>
              <span>{t('sd.statDeleted', { n: st.deleted })}</span>
              <span>{t('sd.statBlocked', { n: st.blocked })}</span>
              <span>{t('sd.statKicked', { n: st.kicked })}</span>
              <span>{t('sd.statBanned', { n: st.banned })}</span>
            </div>
            <div className="flex items-center gap-3">
              {online ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.scamdetector.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('sd.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.scamdetector.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('sd.connecting') : t('sd.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('sd.cfgTitle')} hint={t('sd.cfgHint')} />
            <Row label={t('sd.enabled')}>
              <Toggle on={cfg.enabled} onChange={(v) => setCfg({ enabled: v })} />
            </Row>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('sd.minChannels')}>
                <input className="input" type="number" min={2} value={cfg.minChannels} onChange={(e) => setCfg({ minChannels: Math.max(2, Number(e.target.value) || 3) })} />
              </Field>
              <Field label={t('sd.window')}>
                <input className="input" type="number" min={5} value={cfg.windowSeconds} onChange={(e) => setCfg({ windowSeconds: Math.max(5, Number(e.target.value) || 15) })} />
              </Field>
              <Field label={t('sd.minAttachments')}>
                <input className="input" type="number" min={1} value={cfg.minAttachments} onChange={(e) => setCfg({ minAttachments: Math.max(1, Number(e.target.value) || 4) })} />
              </Field>
            </div>
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('sd.autoBlock')}>
                <Toggle on={cfg.autoBlock} onChange={(v) => setCfg({ autoBlock: v })} />
              </Row>
              <Row label={t('sd.autoDelete')} hint={t('sd.permsHint')}>
                <Toggle on={cfg.autoDelete} onChange={(v) => setCfg({ autoDelete: v })} />
              </Row>
              <Row label={t('sd.autoKick')} hint={t('sd.permsHint')}>
                <Toggle on={cfg.autoKick} onChange={(v) => setCfg({ autoKick: v })} />
              </Row>
              <Row label={t('sd.autoBan')} hint={t('sd.permsHint')}>
                <Toggle on={cfg.autoBan} onChange={(v) => setCfg({ autoBan: v })} />
              </Row>
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle title={t('sd.incidents')} />
              {state.incidents.length > 0 && (
                <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.scamdetector.clearIncidents().then(setState)}>
                  <Trash2 className="size-3" /> {t('sd.clearIncidents')}
                </button>
              )}
            </div>
            {state.incidents.length === 0 ? (
              <p className="text-[12px] text-faint">{t('sd.noIncidents')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.incidents.map((inc) => (
                  <div key={inc.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    {inc.avatarUrl ? <img src={inc.avatarUrl} className="size-8 rounded-full" /> : <div className="size-8 rounded-full bg-raised" />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{inc.userName}</div>
                      <div className="truncate text-[11.5px] text-muted">
                        {inc.guildName} · {inc.channels.length} {t('sd.channelsWord')} · {inc.actions}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-faint">{new Date(inc.at).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('sd.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.scamdetector.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('sd.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('sd.logEmpty')}</span>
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
