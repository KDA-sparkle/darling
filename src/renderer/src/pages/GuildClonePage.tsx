import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Copy, Power, Play, Square, AlertTriangle } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Toggle, ConsoleBox } from '../components/ui'
import { GC_DEFAULT_CONFIG, type GcConfig, type GcState } from '@shared/guildclone'

const EMPTY: GcState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...GC_DEFAULT_CONFIG },
  running: false,
  guilds: [],
  logs: []
}

const LINK_STYLE: Record<GcState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function GuildClonePage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<GcState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.guildclone.getState().then(setState)
    return window.guildclone.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<GcConfig>): void => {
    void window.guildclone.setConfig(x).then(setState)
  }

  const ownedTargets = state.guilds.filter((g) => g.owner)
  const targetChosen = state.guilds.find((g) => g.id === c.targetId)
  const canRun = online && !state.running && c.sourceId && c.targetId && c.sourceId !== c.targetId

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Copy className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.guildclone.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('gc.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`gc.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-[12.5px] text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>{t('gc.warning')}</span>
      </div>

      <Card className="space-y-4">
        <SectionTitle title={t('gc.connTitle')} hint={t('gc.connHint')} />
        <Field label={t('gc.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.guildclone.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('gc.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.guildclone.disconnect().then(setState)}>
              <Power className="size-4" /> {t('gc.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.guildclone.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('gc.connecting') : t('gc.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('gc.cfgTitle')} hint={t('gc.cfgHint')} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('gc.source')} hint={t('gc.sourceHint')}>
            <select className="input" value={c.sourceId} disabled={!online} onChange={(e) => patch({ sourceId: e.target.value })}>
              <option value="">{online ? t('gc.pickServer') : t('gc.connectFirst')}</option>
              {state.guilds.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.owner ? ' ♛' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('gc.target')} hint={t('gc.targetHint')}>
            <select className="input" value={c.targetId} disabled={!online} onChange={(e) => patch({ targetId: e.target.value })}>
              <option value="">{online ? t('gc.pickServer') : t('gc.connectFirst')}</option>
              {ownedTargets.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {online && ownedTargets.length === 0 && <p className="text-[12px] text-amber-300">{t('gc.noOwned')}</p>}
        <div className="space-y-3 border-t border-white/5 pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t('gc.cloneInfo')}</div>
              <div className="text-[12px] text-muted">{t('gc.cloneInfoHint')}</div>
            </div>
            <Toggle on={c.cloneServerInfo} onChange={(v) => patch({ cloneServerInfo: v })} label={t('gc.cloneInfo')} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">{t('gc.clonePerms')}</div>
              <div className="text-[12px] text-muted">{t('gc.clonePermsHint')}</div>
            </div>
            <Toggle on={c.clonePerms} onChange={(v) => patch({ clonePerms: v })} label={t('gc.clonePerms')} />
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-white/5 pt-4">
          {state.running ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.guildclone.stop().then(setState)}>
              <Square className="size-4" /> {t('gc.stop')}
            </button>
          ) : (
            <button className="btn-primary inline-flex items-center gap-2" disabled={!canRun} onClick={() => void window.guildclone.run().then(setState)}>
              <Play className="size-4" /> {t('gc.run')}
            </button>
          )}
          {targetChosen && !state.running && <span className="text-[12px] text-muted">{t('gc.willWipe').replace('{name}', targetChosen.name)}</span>}
        </div>
      </Card>

      <ConsoleBox
        title={t('gc.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.guildclone.clearLog().then(setState)}>
            {t('gc.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('gc.logEmpty')}</span>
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
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
