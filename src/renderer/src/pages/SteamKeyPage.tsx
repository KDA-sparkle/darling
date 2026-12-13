import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { KeyRound, Power, Plus, Trash2, Check, ShieldAlert } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox } from '../components/ui'
import { SKR_DEFAULT_CONFIG, type SkrConfig, type SkrMode, type SkrState } from '@shared/steamkey'

const EMPTY: SkrState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...SKR_DEFAULT_CONFIG },
  cookiesSet: false,
  stats: { ok: 0, failed: 0, owned: 0, queued: 0 },
  pausedUntil: 0,
  logs: []
}

const LINK_STYLE: Record<SkrState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function IdList({ ids, onChange, placeholder, addLabel }: { ids: string[]; onChange: (ids: string[]) => void; placeholder: string; addLabel: string }): ReactNode {
  const [val, setVal] = useState('')
  const add = (): void => {
    const id = val.trim()
    if (!/^\d{5,}$/.test(id) || ids.includes(id)) return
    onChange([...ids, id])
    setVal('')
  }
  return (
    <div>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder={placeholder}
          value={val}
          onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="btn-primary inline-flex items-center gap-1" disabled={!/^\d{5,}$/.test(val.trim())} onClick={add} title={addLabel}>
          <Plus className="size-4" />
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {ids.map((id) => (
          <div key={id} className="group flex items-center gap-2 py-0.5 text-[13px]">
            <span className="truncate font-mono text-ink">{id}</span>
            <button className="btn-ghost ml-auto !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100" onClick={() => onChange(ids.filter((x) => x !== id))}>
              <Trash2 className="size-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SteamKeyPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SkrState>(EMPTY)
  const [sid, setSid] = useState('')
  const [sls, setSls] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.steamkey.getState().then(setState)
    return window.steamkey.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const s = state.stats
  const patch = (x: Partial<SkrConfig>): void => {
    void window.steamkey.setConfig(x).then(setState)
  }
  const saveCookies = (): void => {
    if (!sid.trim() || !sls.trim()) return
    void window.steamkey.setCookies(sid.trim(), sls.trim()).then(setState)
    setSid('')
    setSls('')
  }
  const pausedLeft = state.pausedUntil > Date.now() ? Math.ceil((state.pausedUntil - Date.now()) / 60000) : 0

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <KeyRound className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.steamkey.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('skr.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`skr.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('skr.connTitle')} hint={t('skr.connHint')} />
        <Field label={t('skr.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.steamkey.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('skr.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.steamkey.disconnect().then(setState)}>
              <Power className="size-4" /> {t('skr.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.steamkey.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('skr.connecting') : t('skr.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-3">
        <SectionTitle title={t('skr.cookiesTitle')} hint={state.cookiesSet ? t('skr.cookiesSet') : t('skr.cookiesUnset')} />
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3 text-[12px] text-amber-300">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t('skr.cookiesWarn')}</span>
        </div>
        <Field label="sessionid" hint={t('skr.cookiesHow')}>
          <input className="input" type="password" value={sid} placeholder={state.cookiesSet ? '••••••••' : 'sessionid'} onChange={(e) => setSid(e.target.value)} />
        </Field>
        <Field label="steamLoginSecure">
          <input className="input" type="password" value={sls} placeholder={state.cookiesSet ? '••••••••' : 'steamLoginSecure'} onChange={(e) => setSls(e.target.value)} />
        </Field>
        <div className="flex items-center gap-2">
          <button className="btn-primary inline-flex items-center gap-1.5" disabled={!sid.trim() || !sls.trim()} onClick={saveCookies}>
            <Check className="size-4" /> {t('skr.saveCookies')}
          </button>
          {state.cookiesSet && (
            <button className="btn-quiet inline-flex items-center gap-1.5" onClick={() => void window.steamkey.clearCookies().then(setState)}>
              <Trash2 className="size-4" /> {t('skr.clearCookies')}
            </button>
          )}
        </div>
      </Card>

      <Card className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[13px] font-semibold text-ink">{t('skr.master')}</div>
          <div className="mt-0.5 text-[12px] text-muted">{t('skr.masterHint')}</div>
        </div>
        <Toggle on={state.enabled} onChange={(v) => void window.steamkey.setEnabled(v).then(setState)} label={t('skr.master')} />
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('skr.cfgTitle')} hint={t('skr.cfgHint')} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('skr.mode')}>
            <select className="input" value={c.mode} onChange={(e) => patch({ mode: e.target.value as SkrMode })}>
              <option value="allowlist">{t('skr.mode.allowlist')}</option>
              <option value="all">{t('skr.mode.all')}</option>
            </select>
          </Field>
          <label className="flex items-end gap-2 pb-2 text-[13px] text-ink">
            <Toggle on={c.watchDms} onChange={(v) => patch({ watchDms: v })} /> {t('skr.watchDms')}
          </label>
        </div>
        {c.mode === 'allowlist' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={t('skr.servers')} hint={t('skr.serversHint')}>
              <IdList ids={c.guildIds} onChange={(ids) => patch({ guildIds: ids })} placeholder={t('skr.serverId')} addLabel={t('skr.add')} />
            </Field>
            <Field label={t('skr.channels')} hint={t('skr.channelsHint')}>
              <IdList ids={c.channelIds} onChange={(ids) => patch({ channelIds: ids })} placeholder={t('skr.channelId')} addLabel={t('skr.add')} />
            </Field>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label={t('skr.delay')}>
            <input className="input" type="number" min={1} value={c.delaySeconds} onChange={(e) => patch({ delaySeconds: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
          <Field label={t('skr.maxFph')}>
            <input className="input" type="number" min={1} value={c.maxFailuresPerHour} onChange={(e) => patch({ maxFailuresPerHour: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
          <Field label={t('skr.cooldown')}>
            <input className="input" type="number" min={1} value={c.cooldownMinutes} onChange={(e) => patch({ cooldownMinutes: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
          <Field label={t('skr.maxFpm')}>
            <input className="input" type="number" min={0} value={c.maxFailsPerMessage} onChange={(e) => patch({ maxFailsPerMessage: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
          <span>{t('skr.redeemed')}: <b className="text-emerald-400">{s.ok}</b></span>
          <span>{t('skr.owned')}: <b className="text-ink">{s.owned}</b></span>
          <span>{t('skr.failed')}: <b className="text-ink">{s.failed}</b></span>
          <span>{t('skr.queued')}: <b className="text-ink">{s.queued}</b></span>
          {pausedLeft > 0 && <span className="text-amber-400">{t('skr.paused')}: ~{pausedLeft} min</span>}
        </div>
      </Card>

      <ConsoleBox
        title={t('skr.log')}
        scrollRef={logRef}
        actions={
          <div className="flex items-center gap-1">
            <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.steamkey.clearSeen().then(setState)}>
              {t('skr.clearSeen')}
            </button>
            <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.steamkey.clearLog().then(setState)}>
              {t('skr.clear')}
            </button>
          </div>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('skr.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'success' && 'text-emerald-400', l.level === 'warn' && 'text-amber-400')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
