import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Terminal, Power, Plus, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Toggle, ConsoleBox } from '../components/ui'
import { CR_INTERVAL_FLOOR, CR_MAX_COMMANDS, newCrCommand, type CrCommand, type CrState } from '@shared/cmdrunner'

const EMPTY: CrState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { commands: [] },
  stats: {},
  logs: []
}

const LINK_STYLE: Record<CrState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function CmdRunnerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<CrState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.cmdrunner.getState().then(setState)
    return window.cmdrunner.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const commands = state.config.commands

  const saveCommands = (next: CrCommand[]): void => {
    void window.cmdrunner.setConfig({ commands: next }).then(setState)
  }
  const updateCmd = (id: string, patch: Partial<CrCommand>): void => {
    saveCommands(commands.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }
  const addCmd = (): void => {
    if (commands.length >= CR_MAX_COMMANDS) return
    saveCommands([...commands, newCrCommand()])
  }
  const removeCmd = (id: string): void => {
    saveCommands(commands.filter((c) => c.id !== id))
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Terminal className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.cmdrunner.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('cr.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`cr.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-[12.5px] text-amber-200">
        <Terminal className="mt-0.5 size-4 shrink-0" />
        <span>{t('cr.warning')}</span>
      </div>

      <Card className="space-y-4">
        <SectionTitle title={t('cr.connTitle')} hint={t('cr.connHint')} />
        <Field label={t('cr.account')}>
          <select
            className="input"
            value={state.accountId ?? ''}
            disabled={online || connecting}
            onChange={(e) => void window.cmdrunner.setAccount(e.target.value || null).then(setState)}
          >
            <option value="">{t('cr.accountPlaceholder')}</option>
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
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.cmdrunner.disconnect().then(setState)}>
              <Power className="size-4" /> {t('cr.disconnect')}
            </button>
          ) : (
            <button
              className="btn-primary inline-flex items-center gap-2"
              disabled={!state.accountId || connecting}
              onClick={() => void window.cmdrunner.connect().then(setState)}
            >
              <Power className="size-4" /> {connecting ? t('cr.connecting') : t('cr.connect')}
            </button>
          )}
          {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
        </div>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t('cr.master')}</div>
            <div className="text-[12px] text-muted">{t('cr.masterHint')}</div>
          </div>
          <Toggle on={state.enabled} onChange={(v) => void window.cmdrunner.setEnabled(v).then(setState)} label={t('cr.master')} />
        </div>

        <div className="flex items-center justify-between">
          <SectionTitle title={t('cr.cmdsTitle')} hint={t('cr.cmdsHint')} />
          <button className="btn-primary inline-flex items-center gap-1" disabled={commands.length >= CR_MAX_COMMANDS} onClick={addCmd}>
            <Plus className="size-4" /> {t('cr.add')}
          </button>
        </div>

        {commands.length === 0 ? (
          <p className="text-[13px] text-faint">{t('cr.cmdsEmpty')}</p>
        ) : (
          <div className="space-y-3">
            {commands.map((cmd) => {
              const st = state.stats[cmd.id]
              return (
                <div key={cmd.id} className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3.5">
                  <div className="flex items-center gap-3">
                    <input
                      className="input flex-1"
                      placeholder={t('cr.labelPh')}
                      value={cmd.label}
                      onChange={(e) => updateCmd(cmd.id, { label: e.target.value })}
                    />
                    <Toggle on={cmd.enabled} onChange={(v) => updateCmd(cmd.id, { enabled: v })} label={cmd.label || 'command'} />
                    <button className="btn-ghost !px-2 !py-1 text-rose-300" onClick={() => removeCmd(cmd.id)}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
                    <Field label={t('cr.text')} hint={t('cr.textHint')}>
                      <input className="input" placeholder={t('cr.textPh')} value={cmd.text} onChange={(e) => updateCmd(cmd.id, { text: e.target.value })} />
                    </Field>
                    <Field label={t('cr.channel')} hint={t('cr.channelHint')}>
                      <input className="input" placeholder={t('cr.channelPh')} value={cmd.channelId} onChange={(e) => updateCmd(cmd.id, { channelId: e.target.value.replace(/\D/g, '') })} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-[140px_140px_1fr]">
                    <Field label={t('cr.interval')} hint="s">
                      <input
                        className="input"
                        type="number"
                        min={CR_INTERVAL_FLOOR}
                        value={cmd.intervalSec}
                        onChange={(e) => updateCmd(cmd.id, { intervalSec: Math.max(CR_INTERVAL_FLOOR, Number(e.target.value) || CR_INTERVAL_FLOOR) })}
                      />
                    </Field>
                    <Field label={t('cr.jitter')} hint="s">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={cmd.jitterSec}
                        onChange={(e) => updateCmd(cmd.id, { jitterSec: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </Field>
                    <div className="flex items-end justify-between gap-3 pb-1">
                      <label className="flex items-center gap-2 text-[13px] text-muted">
                        <Toggle on={cmd.typing} onChange={(v) => updateCmd(cmd.id, { typing: v })} label="typing" />
                        {t('cr.typing')}
                      </label>
                      {st && <span className="text-[11px] text-faint">{t('cr.sent')}: {st.sent}</span>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <ConsoleBox
        title={t('cr.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.cmdrunner.clearLog().then(setState)}>
            {t('cr.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('cr.logEmpty')}</span>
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
