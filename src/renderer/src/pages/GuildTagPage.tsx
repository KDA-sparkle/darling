import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Plus, Power, Tag, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { GtState, GtTag } from '@shared/guildtag'

const EMPTY: GtState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { enabled: false, intervalSeconds: 3600, tags: [] },
  running: false,
  currentIndex: 0,
  logs: []
}

const LINK_STYLE: Record<GtState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function GuildTagPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GtState>(EMPTY)
  const [interval, setIntervalVal] = useState('3600')
  const [name, setName] = useState('')
  const [guild, setGuild] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.guildtag.getState().then((s) => {
      setState(s)
      setIntervalVal(String(s.config.intervalSeconds))
    })
    return window.guildtag.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<GtState['config']>): void => void window.guildtag.setConfig(patch).then(setState)

  const addTag = (): void => {
    const g = guild.trim()
    const n = name.trim() || g
    if (!/^\d{5,25}$/.test(g)) return
    const tags: GtTag[] = [...cfg.tags, { guildId: g, name: n }]
    setCfg({ tags })
    setName('')
    setGuild('')
  }

  const removeTag = (i: number): void => {
    setCfg({ tags: cfg.tags.filter((_, idx) => idx !== i) })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Tag className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.guildtag.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gt.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`gt.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Tag className="size-6" />} text={t('gt.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('gt.connTitle')} hint={t('gt.connHint')} />
            <Field label={t('gt.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.guildtag.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('gt.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.guildtag.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('gt.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.guildtag.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('gt.connecting') : t('gt.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('gt.tagsTitle')} hint={t('gt.tagsHint')} />
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <Field label={t('gt.tagName')}>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label={t('gt.tagGuild')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  value={guild}
                  onChange={(e) => setGuild(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addTag()}
                />
              </Field>
              <div className="flex items-end">
                <button className="btn-quiet inline-flex items-center gap-2" onClick={addTag}>
                  <Plus className="size-4" /> {t('gt.addTag')}
                </button>
              </div>
            </div>
            {cfg.tags.length === 0 ? (
              <p className="text-[12px] text-faint">{t('gt.tagsEmpty')}</p>
            ) : (
              <div className="space-y-1.5">
                {cfg.tags.map((tag, i) => (
                  <div
                    key={`${tag.guildId}-${i}`}
                    className={cx(
                      'flex items-center gap-3 rounded-lg px-3 py-2 ring-1',
                      state.running && state.currentIndex === i ? 'bg-accent/10 ring-accent/30' : 'bg-base/40 ring-line/10'
                    )}
                  >
                    <Tag className="size-4 text-accent/70" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{tag.name}</div>
                      <div className="truncate font-mono text-[11px] text-faint">{tag.guildId}</div>
                    </div>
                    <button className="btn-ghost !px-2 !py-1 text-[11px]" onClick={() => void window.guildtag.applyNow(i)}>
                      {t('gt.applyNow')}
                    </button>
                    <button className="text-faint hover:text-rose-400" onClick={() => removeTag(i)}>
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('gt.cfgTitle')} hint={t('gt.cfgHint')} />
            <Field label={t('gt.interval')} hint={t('gt.intervalHint')}>
              <input
                className="input"
                type="number"
                min={60}
                value={interval}
                onChange={(e) => setIntervalVal(e.target.value)}
                onBlur={() => setCfg({ intervalSeconds: Math.max(60, Number(interval) || 3600) })}
              />
            </Field>
            <div className="flex items-center gap-3">
              {state.running ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.guildtag.stop().then(setState)}>
                  {t('gt.stop')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={cfg.tags.length === 0}
                  onClick={() => void window.guildtag.start().then(setState)}
                >
                  {t('gt.start')}
                </button>
              )}
              {state.running && (
                <span className="text-[12px] text-accent">
                  {t('gt.running')} · {t('gt.current', { name: cfg.tags[state.currentIndex]?.name ?? '?' })}
                </span>
              )}
            </div>
          </Card>

          <ConsoleBox
            title={t('gt.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.guildtag.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('gt.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('gt.logEmpty')}</span>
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
