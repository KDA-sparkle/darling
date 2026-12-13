import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Radar, Power, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { MsgLink } from '../components/MsgLink'
import { PA_DEFAULT_CONFIG, type PaConfig, type PaState } from '@shared/pingread'

const EMPTY: PaState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...PA_DEFAULT_CONFIG },
  readCount: 0,
  logs: []
}

const LINK_STYLE: Record<PaState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function IdList({
  label,
  hint,
  ids,
  onChange,
  placeholder
}: {
  label: string
  hint: string
  ids: string[]
  onChange: (ids: string[]) => void
  placeholder: string
}): ReactNode {
  const [val, setVal] = useState('')
  const add = (): void => {
    const id = val.trim()
    if (!/^\d{5,}$/.test(id) || ids.includes(id)) return
    onChange([...ids, id])
    setVal('')
  }
  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder={placeholder}
          value={val}
          onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="btn-primary inline-flex items-center gap-1" disabled={!/^\d{5,}$/.test(val.trim())} onClick={add}>
          <Plus className="size-4" />
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {ids.map((id) => (
          <div key={id} className="group flex items-center gap-2 py-0.5 text-[13px]">
            <span className="truncate font-mono text-ink">{id}</span>
            <button
              className="btn-ghost ml-auto !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100"
              onClick={() => onChange(ids.filter((x) => x !== id))}
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        ))}
      </div>
    </Field>
  )
}

export function PingReadPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<PaState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.pingread.getState().then(setState)
    return window.pingread.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (p: Partial<PaConfig>): void => {
    void window.pingread.setConfig(p).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Radar className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.pingread.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('pa.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`pa.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Radar className="size-6" />} text={t('pa.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('pa.connTitle')} hint={t('pa.connHint')} />
            <Field label={t('pa.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.pingread.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('pa.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.pingread.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('pa.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.pingread.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('pa.connecting') : t('pa.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('pa.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('pa.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.pingread.setEnabled(v).then(setState)} label={t('pa.master')} />
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('pa.cfgTitle')} hint={t('pa.cfgHint')} />
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.includeEveryone} onChange={(v) => patch({ includeEveryone: v })} /> {t('pa.everyone')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.all} onChange={(v) => patch({ all: v })} /> {t('pa.all')}
              </label>
            </div>
            {!c.all && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <IdList
                  label={t('pa.servers')}
                  hint={t('pa.serversHint')}
                  ids={c.servers}
                  onChange={(ids) => patch({ servers: ids })}
                  placeholder={t('pa.serverId')}
                />
                <IdList
                  label={t('pa.channels')}
                  hint={t('pa.channelsHint')}
                  ids={c.channels}
                  onChange={(ids) => patch({ channels: ids })}
                  placeholder={t('pa.channelId')}
                />
              </div>
            )}
          </Card>

          <ConsoleBox
            title={`${t('pa.log')} · ${state.readCount}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.pingread.clearLog().then(setState)}>
                {t('pa.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('pa.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  <b className="text-ink">{l.author}</b> · {l.guild}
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
        </>
      )}
    </div>
  )
}
