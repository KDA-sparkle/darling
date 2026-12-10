import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Twitch, Power, Play, Square, Trash2, Circle } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import {
  PR_ACTIVITY_TYPES,
  PR_DEFAULT_CONFIG,
  PR_STREAM_URL_RE,
  type PrActivityType,
  type PrConfig,
  type PrState,
  type PrStatus
} from '@shared/richpresence'

const EMPTY: PrState = {
  encryptionOk: true,
  link: 'offline',
  tag: null,
  error: null,
  config: { ...PR_DEFAULT_CONFIG },
  accounts: [],
  logs: []
}

const STATUS_DOT: Record<PrStatus, string> = {
  online: 'text-emerald-400',
  idle: 'text-amber-400',
  dnd: 'text-rose-500',
  invisible: 'text-zinc-500'
}

const LINK_STYLE: Record<PrState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function Presence(): ReactNode {
  const { t, settings } = useApp()
  const lang = settings.lang
  const [state, setState] = useState<PrState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.richpresence.getState().then(setState)
    const off = window.richpresence.onEvent(setState)
    return off
  }, [])

  const cfg = state.config
  const patch = (p: Partial<PrConfig>): void => {
    setState((s) => ({ ...s, config: { ...s.config, ...p } }))
    void window.richpresence.setConfig(p).then(setState)
  }

  const verb = (ty: PrActivityType): string => {
    const e = PR_ACTIVITY_TYPES.find((x) => x.value === ty)
    return (lang === 'en' ? e?.en : e?.fr) ?? ty
  }

  const streaming = cfg.type === 'STREAMING'
  const urlOk = !streaming || !cfg.url || PR_STREAM_URL_RE.test(cfg.url)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Twitch className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.richpresence.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('pr.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`pr.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Twitch className="size-6" />} text={t('pr.noAccounts')} />
        </Card>
      ) : (
        <>
          {/* Master switch */}
          <Card className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                <Power className="size-4 text-accent" /> {t('pr.masterLabel')}
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{t('pr.masterHint')}</p>
            </div>
            <Toggle on={cfg.enabled} onChange={(v) => patch({ enabled: v })} label={t('pr.masterLabel')} />
          </Card>

          <Card className="space-y-5">
            <SectionTitle title={t('pr.configTitle')} hint={t('pr.configHint')} />

            <Field label={t('pr.account')}>
              <select
                className="input"
                value={cfg.accountId ?? ''}
                onChange={(e) => patch({ accountId: e.target.value || null })}
              >
                <option value="">{t('pr.accountPlaceholder')}</option>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                    {a.username ? ` (${a.username})` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t('pr.type')}>
              <Segmented<PrActivityType>
                value={cfg.type}
                onChange={(v) => patch({ type: v })}
                options={PR_ACTIVITY_TYPES.map((o) => ({ value: o.value, label: lang === 'en' ? o.en : o.fr }))}
              />
            </Field>

            <Field label={t('pr.name')} hint={t('pr.nameHint')}>
              <input
                className="input"
                value={cfg.name}
                maxLength={128}
                placeholder="Darling"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>

            {streaming && (
              <Field label={t('pr.url')} hint={t('pr.urlHint')}>
                <input
                  className={cx('input', !urlOk && 'ring-1 ring-rose-500/50')}
                  value={cfg.url}
                  placeholder="https://www.twitch.tv/kda_sythra"
                  onChange={(e) => patch({ url: e.target.value })}
                />
                {!urlOk && <span className="mt-1 block text-[11.5px] text-rose-400">{t('pr.urlBad')}</span>}
              </Field>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={t('pr.details')} hint={t('pr.optional')}>
                <input
                  className="input"
                  value={cfg.details}
                  maxLength={128}
                  onChange={(e) => patch({ details: e.target.value })}
                />
              </Field>
              <Field label={t('pr.state')} hint={t('pr.optional')}>
                <input
                  className="input"
                  value={cfg.state}
                  maxLength={128}
                  onChange={(e) => patch({ state: e.target.value })}
                />
              </Field>
            </div>

            <Field label={t('pr.status')}>
              <Segmented<PrStatus>
                value={cfg.status}
                onChange={(v) => patch({ status: v })}
                options={[
                  { value: 'online', label: t('pr.status.online') },
                  { value: 'idle', label: t('pr.status.idle') },
                  { value: 'dnd', label: t('pr.status.dnd') },
                  { value: 'invisible', label: t('pr.status.invisible') }
                ]}
              />
            </Field>
          </Card>

          {/* Live preview */}
          <Card>
            <SectionTitle title={t('pr.preview')} />
            <div className="rounded-xl border border-line/10 bg-black/30 p-4">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-faint">
                <Circle className={cx('size-2.5 fill-current', STATUS_DOT[cfg.status])} />
                {verb(cfg.type)}
              </div>
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-lg bg-accent/15 text-accent">
                  <Twitch className="size-6" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold text-ink">{cfg.name || 'Darling'}</div>
                  {cfg.details && <div className="truncate text-[12.5px] text-muted">{cfg.details}</div>}
                  {cfg.state && <div className="truncate text-[12.5px] text-muted">{cfg.state}</div>}
                </div>
              </div>
              {streaming && cfg.url && urlOk && (
                <a
                  href={cfg.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block rounded-md bg-accent/15 px-3 py-1.5 text-[12px] font-medium text-accent hover:bg-accent/25"
                >
                  {t('pr.watch')}
                </a>
              )}
            </div>
          </Card>

          {/* Manual controls */}
          <div className="flex items-center gap-3">
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!cfg.accountId || state.link === 'connecting' || state.link === 'online'}
              onClick={() => void window.richpresence.start().then(setState)}
            >
              <Play className="size-4" /> {t('pr.start')}
            </button>
            <button
              className="btn-quiet inline-flex items-center gap-2"
              disabled={state.link === 'offline'}
              onClick={() => void window.richpresence.stop().then(setState)}
            >
              <Square className="size-4" /> {t('pr.stop')}
            </button>
            {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
          </div>

          <ConsoleBox
            title={t('pr.logs')}
            scrollRef={logRef}
            actions={
              <button
                className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]"
                onClick={() => void window.richpresence.clearLogs().then(setState)}
              >
                <Trash2 className="size-3" /> {t('pr.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('pr.logsEmpty')}</span>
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
