import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Gift, Power, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Toggle, ConsoleBox } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import { GW_DEFAULT_CONFIG, GW_DELAY_CEIL, GW_DELAY_FLOOR, type GwConfig, type GwState } from '@shared/giveaway'

const EMPTY: GwState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...GW_DEFAULT_CONFIG },
  joined: 0,
  skipped: 0,
  entries: [],
  logs: []
}

const LINK_STYLE: Record<GwState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function TokenList({
  label,
  hint,
  items,
  onChange,
  placeholder,
  numeric
}: {
  label: string
  hint: string
  items: string[]
  onChange: (v: string[]) => void
  placeholder: string
  numeric?: boolean
}): ReactNode {
  const [val, setVal] = useState('')
  const norm = (s: string): string => (numeric ? s.replace(/\D/g, '') : s.trim().toLowerCase())
  const ok = numeric ? /^\d{5,}$/.test(val.trim()) : val.trim().length > 0
  const add = (): void => {
    const v = norm(val)
    if (!v || items.includes(v)) return
    onChange([...items, v])
    setVal('')
  }
  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder={placeholder}
          value={val}
          onChange={(e) => setVal(numeric ? e.target.value.replace(/\D/g, '') : e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="btn-primary inline-flex items-center gap-1" disabled={!ok} onClick={add}>
          <Plus className="size-4" />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((it) => (
          <span key={it} className="group inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-1 text-[12px] text-ink ring-1 ring-white/5">
            <span className={numeric ? 'font-mono' : ''}>{it}</span>
            <button className="opacity-50 transition hover:text-danger hover:opacity-100" onClick={() => onChange(items.filter((x) => x !== it))}>
              <Trash2 className="size-3" />
            </button>
          </span>
        ))}
      </div>
    </Field>
  )
}

export function GiveawayPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GwState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.giveaway.getState().then(setState)
    return window.giveaway.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<GwConfig>): void => {
    void window.giveaway.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Gift className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.giveaway.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gw.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`gw.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-[12.5px] text-amber-200">
        <Gift className="mt-0.5 size-4 shrink-0" />
        <span>{t('gw.warning')}</span>
      </div>

      <Card className="space-y-4">
        <SectionTitle title={t('gw.connTitle')} hint={t('gw.connHint')} />
        <Field label={t('gw.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.giveaway.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('gw.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.giveaway.disconnect().then(setState)}>
              <Power className="size-4" /> {t('gw.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.giveaway.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('gw.connecting') : t('gw.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('gw.cfgTitle')} hint={t('gw.cfgHint')} />
        <p className="-mt-1 text-[12px] text-faint">{t('gw.perAccount')}</p>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t('gw.master')}</div>
            <div className="text-[12px] text-muted">{t('gw.masterHint')}</div>
          </div>
          <Toggle on={state.enabled} onChange={(v) => void window.giveaway.setEnabled(v).then(setState)} label={t('gw.master')} />
        </div>

        <TokenList label={t('gw.keywords')} hint={t('gw.keywordsHint')} items={c.keywords} placeholder={t('gw.keywordsPh')} onChange={(v) => patch({ keywords: v })} />
        <TokenList label={t('gw.blacklist')} hint={t('gw.blacklistHint')} items={c.blacklist} placeholder={t('gw.blacklistPh')} onChange={(v) => patch({ blacklist: v })} />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <Toggle on={c.botsOnly} onChange={(v) => patch({ botsOnly: v })} label={t('gw.botsOnly')} />
          <Toggle on={c.requireButton} onChange={(v) => patch({ requireButton: v })} label={t('gw.requireButton')} />
          <Toggle on={c.reactFallback} onChange={(v) => patch({ reactFallback: v })} label={t('gw.reactFallback')} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label={t('gw.minDelay')} hint={`${GW_DELAY_FLOOR}-${GW_DELAY_CEIL}s`}>
            <input
              className="input"
              type="number"
              min={GW_DELAY_FLOOR}
              max={GW_DELAY_CEIL}
              value={c.minDelay}
              onChange={(e) => patch({ minDelay: Number(e.target.value) || GW_DELAY_FLOOR })}
            />
          </Field>
          <Field label={t('gw.maxDelay')} hint={`${GW_DELAY_FLOOR}-${GW_DELAY_CEIL}s`}>
            <input
              className="input"
              type="number"
              min={GW_DELAY_FLOOR}
              max={GW_DELAY_CEIL}
              value={c.maxDelay}
              onChange={(e) => patch({ maxDelay: Number(e.target.value) || c.minDelay })}
            />
          </Field>
        </div>

        <TokenList label={t('gw.guilds')} hint={t('gw.guildsHint')} items={c.guildIds} placeholder={t('gw.idPh')} numeric onChange={(v) => patch({ guildIds: v })} />
        <TokenList label={t('gw.channels')} hint={t('gw.channelsHint')} items={c.channelIds} placeholder={t('gw.idPh')} numeric onChange={(v) => patch({ channelIds: v })} />
      </Card>

      <ConsoleBox
        title={t('gw.log')}
        scrollRef={logRef}
        actions={
          <>
            <span className="text-[11px] text-muted">
              {t('gw.joined')}: <b className="text-emerald-300">{state.joined}</b>
              {state.skipped ? ` · ${t('gw.skipped')}: ${state.skipped}` : ''}
            </span>
            <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.giveaway.reset().then(setState)}>
              {t('gw.reset')}
            </button>
            <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.giveaway.clearLog().then(setState)}>
              {t('gw.clear')}
            </button>
          </>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('gw.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div
              key={i}
              className={cx(
                l.level === 'error' && 'text-rose-400',
                l.level === 'warn' && 'text-amber-300',
                l.level === 'ok' && 'text-emerald-300',
                l.level === 'done' && 'text-emerald-400'
              )}
            >
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
              {l.messageId ? (
                <>
                  {' '}
                  <MsgLink guildId={l.guildId} channelId={l.channelId} messageId={l.messageId} />
                </>
              ) : null}
            </div>
          ))
        )}
      </ConsoleBox>

      {state.entries.some((e) => e.messageId) ? (
        <Card>
          <SectionTitle title={t('gw.joined')} />
          <div className="mt-2 space-y-1 text-[12px]">
            {state.entries.map((e, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-faint">{new Date(e.at).toLocaleTimeString()}</span>
                <span className="min-w-0 flex-1 truncate">
                  {e.prize}
                  {e.guildName ? <span className="text-muted"> · {e.guildName}</span> : null}
                </span>
                {e.messageId ? <MsgLink guildId={e.guildId} channelId={e.channelId} messageId={e.messageId} /> : null}
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  )
}
