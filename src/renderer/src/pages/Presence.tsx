import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  Twitch,
  Power,
  Play,
  Square,
  Trash2,
  Circle,
  Image as ImageIcon,
  Clock,
  Users,
  SquareArrowOutUpRight
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Segmented, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import {
  PR_ACTIVITY_TYPES,
  PR_APP_ID_RE,
  PR_DEFAULT_CONFIG,
  PR_STREAM_URL_RE,
  PR_TIMER_MODES,
  prTimerMode,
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

// epoch ms <-> value of an <input type="datetime-local">
function toLocalInput(ms: number | null): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
function fromLocalInput(v: string): number | null {
  if (!v) return null
  const ms = new Date(v).getTime()
  return Number.isNaN(ms) ? null : ms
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
  const appIdOk = PR_APP_ID_RE.test(cfg.applicationId)
  const appIdSet = cfg.applicationId.trim().length > 0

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

          {/* Base activity */}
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

          {/* Rich presence: images, timer, party, buttons */}
          <Card className="space-y-5">
            <SectionTitle title={t('pr.richTitle')} hint={t('pr.richHint')} />

            <Field label={t('pr.appId')} hint={t('pr.appIdHint')}>
              <input
                className={cx('input', appIdSet && !appIdOk && 'ring-1 ring-rose-500/50')}
                value={cfg.applicationId}
                placeholder="1234567890123456789"
                inputMode="numeric"
                onChange={(e) => patch({ applicationId: e.target.value.trim() })}
              />
              {appIdSet && !appIdOk && (
                <span className="mt-1 block text-[11.5px] text-rose-400">{t('pr.appIdBad')}</span>
              )}
              <a
                href="https://discord.com/developers/applications"
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline"
              >
                <SquareArrowOutUpRight className="size-3" /> {t('pr.appIdLink')}
              </a>
            </Field>

            {!appIdOk && (
              <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300 ring-1 ring-amber-400/20">
                {t('pr.richLocked')}
              </div>
            )}

            <div className={cx('space-y-5', !appIdOk && 'pointer-events-none opacity-50')}>
              {/* Large image */}
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label={t('pr.largeImage')} hint={t('pr.imageHint')}>
                  <input
                    className="input"
                    value={cfg.largeImage}
                    maxLength={511}
                    placeholder="https://i.imgur.com/....png"
                    onChange={(e) => patch({ largeImage: e.target.value.trim() })}
                  />
                </Field>
                <Field label={t('pr.largeText')} hint={t('pr.optional')}>
                  <input
                    className="input"
                    value={cfg.largeText}
                    maxLength={128}
                    onChange={(e) => patch({ largeText: e.target.value })}
                  />
                </Field>
              </div>
              {/* Small image */}
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label={t('pr.smallImage')} hint={t('pr.imageHint')}>
                  <input
                    className="input"
                    value={cfg.smallImage}
                    maxLength={511}
                    placeholder="https://i.imgur.com/....png"
                    onChange={(e) => patch({ smallImage: e.target.value.trim() })}
                  />
                </Field>
                <Field label={t('pr.smallText')} hint={t('pr.optional')}>
                  <input
                    className="input"
                    value={cfg.smallText}
                    maxLength={128}
                    onChange={(e) => patch({ smallText: e.target.value })}
                  />
                </Field>
              </div>

              {/* Timer */}
              <Field label={t('pr.timer')} hint={t('pr.timerHint')}>
                <select
                  className="input"
                  value={prTimerMode(cfg)}
                  onChange={(e) => patch({ timerMode: e.target.value as PrConfig['timerMode'] })}
                >
                  {PR_TIMER_MODES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {lang === 'en' ? o.en : o.fr}
                    </option>
                  ))}
                </select>
                {prTimerMode(cfg) === 'custom' && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11.5px] text-muted">{t('pr.timerStart')}</span>
                        <button
                          className="btn-ghost !px-2 !py-0.5 text-[10.5px] text-accent"
                          onClick={() => patch({ timerStart: Date.now() })}
                        >
                          {t('pr.now')}
                        </button>
                      </div>
                      <input
                        type="datetime-local"
                        className="input"
                        value={toLocalInput(cfg.timerStart)}
                        onChange={(e) => patch({ timerStart: fromLocalInput(e.target.value) })}
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11.5px] text-muted">{t('pr.timerEnd')}</span>
                        <button
                          className="btn-ghost !px-2 !py-0.5 text-[10.5px]"
                          onClick={() => patch({ timerStart: null, timerEnd: null })}
                        >
                          {t('pr.clear')}
                        </button>
                      </div>
                      <input
                        type="datetime-local"
                        className="input"
                        value={toLocalInput(cfg.timerEnd)}
                        onChange={(e) => patch({ timerEnd: fromLocalInput(e.target.value) })}
                      />
                    </div>
                  </div>
                )}
              </Field>

              {/* Party */}
              <Field label={t('pr.party')} hint={t('pr.partyHint')}>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    className="input w-24"
                    value={cfg.partyCurrent || 0}
                    onChange={(e) => patch({ partyCurrent: Math.max(0, Number(e.target.value) || 0) })}
                  />
                  <span className="text-[13px] text-muted">{t('pr.partyOf')}</span>
                  <input
                    type="number"
                    min={0}
                    className="input w-24"
                    value={cfg.partyMax || 0}
                    onChange={(e) => patch({ partyMax: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
              </Field>

              {/* Buttons */}
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label={t('pr.button1')}>
                  <input
                    className="input mb-2"
                    value={cfg.button1Text}
                    maxLength={31}
                    placeholder={t('pr.buttonTextPh')}
                    onChange={(e) => patch({ button1Text: e.target.value })}
                  />
                  <input
                    className="input"
                    value={cfg.button1Url}
                    maxLength={511}
                    placeholder="https://..."
                    onChange={(e) => patch({ button1Url: e.target.value.trim() })}
                  />
                </Field>
                <Field label={t('pr.button2')}>
                  <input
                    className="input mb-2"
                    value={cfg.button2Text}
                    maxLength={31}
                    placeholder={t('pr.buttonTextPh')}
                    onChange={(e) => patch({ button2Text: e.target.value })}
                  />
                  <input
                    className="input"
                    value={cfg.button2Url}
                    maxLength={511}
                    placeholder="https://..."
                    onChange={(e) => patch({ button2Url: e.target.value.trim() })}
                  />
                </Field>
              </div>
            </div>
          </Card>

          {/* Live preview */}
          <Card>
            <SectionTitle title={t('pr.preview')} />
            <div className="rounded-xl border border-line/10 bg-black/30 p-4">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-faint">
                <Circle className={cx('size-2.5 fill-current', STATUS_DOT[cfg.status])} />
                {verb(cfg.type)}
              </div>
              <div className="flex items-start gap-3">
                <span className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-accent/15 text-accent">
                  {appIdOk && cfg.largeImage ? (
                    <img src={cfg.largeImage} alt="" className="size-full object-cover" />
                  ) : (
                    <Twitch className="size-7" />
                  )}
                  {appIdOk && cfg.smallImage && (
                    <img
                      src={cfg.smallImage}
                      alt=""
                      className="absolute -bottom-1 -right-1 size-6 rounded-full border-2 border-black/60 object-cover"
                    />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold text-ink">{cfg.name || 'Darling'}</div>
                  {cfg.details && <div className="truncate text-[12.5px] text-muted">{cfg.details}</div>}
                  {cfg.state && <div className="truncate text-[12.5px] text-muted">{cfg.state}</div>}
                  {appIdOk && cfg.partyCurrent > 0 && cfg.partyMax > 0 && (
                    <div className="mt-0.5 flex items-center gap-1 text-[11.5px] text-faint">
                      <Users className="size-3" /> {cfg.partyCurrent} {t('pr.partyOf')} {cfg.partyMax}
                    </div>
                  )}
                  {prTimerMode(cfg) !== 'off' && (
                    <div className="mt-0.5 flex items-center gap-1 text-[11.5px] text-faint">
                      <Clock className="size-3" /> {t('pr.timerOn')}
                    </div>
                  )}
                </div>
              </div>
              {/* Buttons / watch */}
              <div className="mt-3 flex flex-wrap gap-2">
                {streaming && cfg.url && urlOk && (
                  <a
                    href={cfg.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md bg-accent/15 px-3 py-1.5 text-[12px] font-medium text-accent hover:bg-accent/25"
                  >
                    {t('pr.watch')}
                  </a>
                )}
                {appIdOk && cfg.button1Text && (
                  <span className="rounded-md bg-white/5 px-3 py-1.5 text-[12px] font-medium text-ink ring-1 ring-white/10">
                    {cfg.button1Text}
                  </span>
                )}
                {appIdOk && cfg.button2Text && (
                  <span className="rounded-md bg-white/5 px-3 py-1.5 text-[12px] font-medium text-ink ring-1 ring-white/10">
                    {cfg.button2Text}
                  </span>
                )}
              </div>
              {appIdOk && (cfg.largeImage || cfg.smallImage) && (
                <p className="mt-2 flex items-center gap-1 text-[10.5px] text-faint">
                  <ImageIcon className="size-3" /> {t('pr.imagesNote')}
                </p>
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
