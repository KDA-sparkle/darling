import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ScanLine, Power, Download, FolderOpen, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import { IDC_DEFAULT_CONFIG, type IdcConfig, type IdcState } from '@shared/idcollector'

const EMPTY: IdcState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...IDC_DEFAULT_CONFIG },
  counts: { total: 0, messages: 0, mentions: 0, joins: 0 },
  todayTotal: 0,
  lastHour: 0,
  recent: [],
  lastExport: null,
  logs: []
}

const LINK_STYLE: Record<IdcState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function OptToggle({
  label,
  hint,
  on,
  onChange
}: {
  label: string
  hint?: string
  on: boolean
  onChange: (v: boolean) => void
}): ReactNode {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink">{label}</div>
        {hint && <div className="text-[12px] text-muted">{hint}</div>}
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }): ReactNode {
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] px-3.5 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-0.5 text-[18px] font-bold text-ink">{value.toLocaleString()}</div>
    </div>
  )
}

export function IdCollectorPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<IdcState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.idcollector.getState().then(setState)
    return window.idcollector.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<IdcConfig>): void => {
    void window.idcollector.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ScanLine className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.idcollector.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('idc.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`idc.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('idc.connTitle')} hint={t('idc.connHint')} />
        <Field label={t('idc.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.idcollector.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('idc.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.idcollector.disconnect().then(setState)}>
              <Power className="size-4" /> {t('idc.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.idcollector.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('idc.connecting') : t('idc.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('idc.cfgTitle')} hint={t('idc.cfgHint')} />
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t('idc.master')}</div>
            <div className="text-[12px] text-muted">{t('idc.masterHint')}</div>
          </div>
          <Toggle on={state.enabled} onChange={(v) => void window.idcollector.setEnabled(v).then(setState)} label={t('idc.master')} />
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <OptToggle label={t('idc.fromMessages')} hint={t('idc.fromMessagesHint')} on={c.fromMessages} onChange={(v) => patch({ fromMessages: v })} />
          <OptToggle label={t('idc.fromMentions')} hint={t('idc.fromMentionsHint')} on={c.fromMentions} onChange={(v) => patch({ fromMentions: v })} />
          <OptToggle label={t('idc.fromJoins')} hint={t('idc.fromJoinsHint')} on={c.fromJoins} onChange={(v) => patch({ fromJoins: v })} />
        </div>
        <OptToggle label={t('idc.skipBots')} hint={t('idc.skipBotsHint')} on={c.skipBots} onChange={(v) => patch({ skipBots: v })} />
        <Field label={t('idc.guild')} hint={t('idc.guildHint')}>
          <input className="input" value={c.guildId} placeholder={t('idc.guildPh')} onChange={(e) => patch({ guildId: e.target.value.replace(/\D/g, '') })} />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('idc.statsTitle')} hint={t('idc.statsHint')} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label={t('idc.total')} value={state.counts.total} />
          <Stat label={t('idc.today')} value={state.todayTotal} />
          <Stat label={t('idc.lastHour')} value={state.lastHour} />
          <Stat label={t('idc.messages')} value={state.counts.messages} />
          <Stat label={t('idc.mentions')} value={state.counts.mentions} />
          <Stat label={t('idc.joins')} value={state.counts.joins} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary inline-flex items-center gap-2" disabled={state.counts.total === 0} onClick={() => void window.idcollector.export().then(setState)}>
            <Download className="size-4" /> {t('idc.export')}
          </button>
          <button className="btn-ghost inline-flex items-center gap-2" onClick={() => void window.idcollector.openFolder().then(setState)}>
            <FolderOpen className="size-4" /> {t('idc.openFolder')}
          </button>
          <button className="btn-ghost inline-flex items-center gap-2 text-rose-300" disabled={state.counts.total === 0} onClick={() => void window.idcollector.reset().then(setState)}>
            <Trash2 className="size-4" /> {t('idc.reset')}
          </button>
        </div>
        {state.lastExport && <p className="text-[12px] text-muted">{t('idc.lastExport')}: {state.lastExport}</p>}
      </Card>

      <ConsoleBox
        title={t('idc.recentTitle')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.idcollector.clearLog().then(setState)}>
            {t('idc.clear')}
          </button>
        }
      >
        {state.recent.length === 0 ? (
          <span className="text-faint">{t('idc.recentEmpty')}</span>
        ) : (
          state.recent.map((r, i) => (
            <div key={`${r.id}-${i}`}>
              <span className="text-faint">{new Date(r.at).toLocaleTimeString()} </span>
              <span className="text-ink">{r.id}</span>
              <span className="text-faint"> · {t(`idc.src.${r.source}`)}</span>
              {r.messageId ? (
                <>
                  {' '}
                  <MsgLink guildId={r.guildId} channelId={r.channelId} messageId={r.messageId} />
                </>
              ) : null}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
