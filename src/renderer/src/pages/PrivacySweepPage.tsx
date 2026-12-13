import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ShieldAlert, Power, Search, Square, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { PS_DEFAULT_CONFIG, PS_MAX_LIMIT, type PsConfig, type PsScope, type PsState } from '@shared/privacysweep'

const EMPTY: PsState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...PS_DEFAULT_CONFIG },
  scanning: false,
  findings: [],
  stats: { scanned: 0, flagged: 0, deleted: 0, failed: 0 },
  logs: []
}

const LINK_STYLE: Record<PsState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const SCOPES: PsScope[] = ['dms', 'servers', 'all', 'channel']

export function PrivacySweepPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<PsState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.privacysweep.getState().then(setState)
    return window.privacysweep.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const s = state.stats
  const patch = (x: Partial<PsConfig>): void => {
    void window.privacysweep.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ShieldAlert className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.privacysweep.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ps.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ps.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('ps.connTitle')} hint={t('ps.connHint')} />
        <Field label={t('ps.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.privacysweep.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('ps.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.privacysweep.disconnect().then(setState)}>
              <Power className="size-4" /> {t('ps.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.privacysweep.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('ps.connecting') : t('ps.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('ps.cfgTitle')} hint={t('ps.cfgHint')} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px]">
          <Field label={t('ps.scope')}>
            <select className="input" value={c.scope} onChange={(e) => patch({ scope: e.target.value as PsScope })}>
              {SCOPES.map((sc) => (
                <option key={sc} value={sc}>
                  {t(`ps.scope.${sc}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('ps.limit')} hint={`max ${PS_MAX_LIMIT}`}>
            <input
              className="input"
              type="number"
              min={1}
              max={PS_MAX_LIMIT}
              value={c.limit}
              onChange={(e) => patch({ limit: Math.max(1, Math.min(PS_MAX_LIMIT, Number(e.target.value) || 1)) })}
            />
          </Field>
        </div>
        {c.scope === 'channel' && (
          <Field label={t('ps.channel')} hint={t('ps.channelHint')}>
            <input className="input" value={c.channelId} placeholder={t('ps.channelPh')} onChange={(e) => patch({ channelId: e.target.value.replace(/\D/g, '') })} />
          </Field>
        )}
        <p className="text-[12px] text-muted">{t('ps.scopeNote')}</p>
        <div className="flex flex-wrap items-center gap-3">
          {state.scanning ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.privacysweep.stop().then(setState)}>
              <Square className="size-4" /> {t('ps.stop')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!online || (c.scope === 'channel' && !c.channelId)}
              onClick={() => void window.privacysweep.scan().then(setState)}
            >
              <Search className="size-4" /> {t('ps.scan')}
            </button>
          )}
          <span className="text-[12px] text-muted">
            {t('ps.scanned')}: <b className="text-ink">{s.scanned}</b> · {t('ps.flagged')}: <b className="text-ink">{s.flagged}</b>
            {s.deleted ? ` · ${t('ps.deleted')}: ${s.deleted}` : ''}
          </span>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle title={t('ps.findingsTitle')} hint={`${state.findings.length}`} />
          {state.findings.length > 0 && (
            <div className="flex items-center gap-2">
              <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => void window.privacysweep.clearFindings().then(setState)}>
                {t('ps.clearFindings')}
              </button>
              <button
                className="btn-primary inline-flex items-center gap-1.5 !py-1.5 !bg-danger hover:!bg-danger/90"
                onClick={() => void window.privacysweep.deleteAll().then(setState)}
              >
                <Trash2 className="size-4" /> {t('ps.deleteAll')}
              </button>
            </div>
          )}
        </div>
        {state.findings.length === 0 ? (
          <EmptyState icon={<ShieldAlert className="size-6" />} text={t('ps.findingsEmpty')} />
        ) : (
          <div className="divide-y divide-line">
            {state.findings.map((f) => (
              <div key={`${f.channelId}:${f.messageId}`} className="flex items-start gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[12px] font-medium text-muted">{f.channelName}</span>
                    {f.kinds.map((k) => (
                      <span key={k} className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                        {k}
                      </span>
                    ))}
                  </div>
                  <div className="mt-1 truncate font-mono text-[12px] text-ink">{f.snippet}</div>
                </div>
                <button
                  className="btn-ghost shrink-0 !px-2 !py-1 hover:!text-danger"
                  title={t('ps.delete')}
                  onClick={() => void window.privacysweep.deleteOne(f.channelId, f.messageId).then(setState)}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ConsoleBox
        title={t('ps.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.privacysweep.clearLog().then(setState)}>
            {t('ps.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('ps.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'done' && 'text-emerald-400')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
