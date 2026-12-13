import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Power, RefreshCw, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { SanReport, SanState } from '@shared/serveranalytics'

const EMPTY: SanState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  config: { selectedGuildId: '' },
  report: null,
  analyzing: false,
  logs: []
}

const LINK_STYLE: Record<SanState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function Stat({ value, label }: { value: string | number; label: string }): ReactNode {
  return (
    <div className="rounded-xl border border-line/10 bg-black/15 px-3 py-2.5">
      <div className="text-[19px] font-bold leading-none text-ink">{value}</div>
      <div className="mt-1 text-[11px] uppercase tracking-[0.08em] text-faint">{label}</div>
    </div>
  )
}

export function ServerAnalyticsPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SanState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.serveranalytics.getState().then(setState)
    return window.serveranalytics.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const sel = state.config.selectedGuildId
  const r: SanReport | null = state.report

  const channelRows: Array<{ key: string; n: number }> = r
    ? [
        { key: 'text', n: r.channels.text },
        { key: 'voice', n: r.channels.voice },
        { key: 'category', n: r.channels.category },
        { key: 'announcement', n: r.channels.announcement },
        { key: 'forum', n: r.channels.forum },
        { key: 'stage', n: r.channels.stage },
        { key: 'other', n: r.channels.other }
      ].filter((c) => c.n > 0)
    : []
  const maxChan = channelRows.reduce((m, c) => Math.max(m, c.n), 1)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <BarChart3 className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.serveranalytics.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('san.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`san.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<BarChart3 className="size-6" />} text={t('san.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('san.connTitle')} hint={t('san.connHint')} />
            <Field label={t('san.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.serveranalytics.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('san.accountPlaceholder')}</option>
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
                <>
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.serveranalytics.disconnect().then(setState)}>
                    <Power className="size-4" /> {t('san.disconnect')}
                  </button>
                  <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.serveranalytics.refresh().then(setState)}>
                    <RefreshCw className="size-4" /> {t('san.refresh')}
                  </button>
                </>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.serveranalytics.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('san.connecting') : t('san.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('san.pickTitle')} hint={t('san.pickHint')} />
            <div className="flex flex-wrap gap-2">
              <select
                className="input flex-1"
                value={sel}
                disabled={!online}
                onChange={(e) => void window.serveranalytics.setConfig({ selectedGuildId: e.target.value }).then(setState)}
              >
                <option value="">{t('san.serverPlaceholder')}</option>
                {state.guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <button
                className="btn-primary inline-flex items-center gap-2"
                disabled={!online || !sel || state.analyzing}
                onClick={() => void window.serveranalytics.analyze(sel).then(setState)}
              >
                <BarChart3 className="size-4" /> {state.analyzing ? t('san.analyzing') : t('san.analyze')}
              </button>
            </div>
            {!online && <p className="text-[12px] text-faint">{t('san.connectFirst')}</p>}
          </Card>

          {r && (
            <Card className="space-y-4">
              <div className="flex items-center gap-3">
                {r.iconUrl ? (
                  <img src={r.iconUrl} alt="" className="size-12 rounded-xl border border-line/10 object-cover" />
                ) : (
                  <div className="grid size-12 place-items-center rounded-xl border border-line/10 bg-raised text-faint">
                    <BarChart3 className="size-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold text-ink">{r.guildName}</div>
                  <div className="truncate text-[11.5px] text-faint">
                    {r.ownerTag ? `${t('san.owner')}: ${r.ownerTag} · ` : ''}
                    {t('san.created')}: {new Date(r.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat value={r.memberCount.toLocaleString()} label={t('san.members')} />
                <Stat value={r.channelTotal} label={t('san.channels')} />
                <Stat value={r.roles} label={t('san.roles')} />
                <Stat value={r.emojis} label={t('san.emojis')} />
                <Stat value={r.stickers} label={t('san.stickers')} />
                <Stat value={r.boosts} label={t('san.boosts')} />
                <Stat value={`${t('san.tier')} ${r.premiumTier}`} label={t('san.boostTier')} />
                <Stat value={t(`san.verif.${r.verificationLevel}`)} label={t('san.verification')} />
              </div>

              {channelRows.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-faint">{t('san.channelBreakdown')}</div>
                  {channelRows.map((c) => (
                    <div key={c.key} className="flex items-center gap-3">
                      <span className="w-28 shrink-0 text-[12px] text-muted">{t(`san.chan.${c.key}`)}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/25">
                        <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.round((c.n / maxChan) * 100)}%` }} />
                      </div>
                      <span className="w-8 shrink-0 text-right text-[12px] font-medium text-ink">{c.n}</span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-faint">{t('san.snapshotAt')}: {new Date(r.at).toLocaleString()}</p>
            </Card>
          )}

          <ConsoleBox
            title={t('san.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.serveranalytics.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('san.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('san.logEmpty')}</span>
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
