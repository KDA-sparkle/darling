import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ShieldAlert, Power, Send, Trash2, Siren, UserPlus, Gavel, Bell } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import { WG_DEFAULT_CONFIG, type WgAction, type WgConfig, type WgState } from '@shared/welcome'

const EMPTY: WgState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { ...WG_DEFAULT_CONFIG },
  guildName: null,
  raidActive: false,
  recentJoins: 0,
  greeted: 0,
  actioned: 0,
  logs: []
}

const LINK_STYLE: Record<WgState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function WelcomeGuard(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<WgState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.welcome.getState().then(setState)
    const off = window.welcome.onEvent(setState)
    return off
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config

  const patch = (p: Partial<WgConfig>): void => {
    void window.welcome.setConfig(p).then(setState)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ShieldAlert className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.welcome.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('wg.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`wg.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldAlert className="size-6" />} text={t('wg.noAccounts')} />
        </Card>
      ) : (
        <>
          {/* Account + connection */}
          <Card className="space-y-4">
            <SectionTitle title={t('wg.connTitle')} hint={t('wg.connHint')} />
            <Field label={t('wg.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.welcome.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('wg.accountPlaceholder')}</option>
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
                <button
                  className="btn-quiet inline-flex items-center gap-2"
                  onClick={() => void window.welcome.disconnect().then(setState)}
                >
                  <Power className="size-4" /> {t('wg.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.welcome.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('wg.connecting') : t('wg.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          {/* Watched server */}
          <Card className="space-y-4">
            <SectionTitle title={t('wg.guildTitle')} hint={t('wg.guildHint')} />
            <Field label={t('wg.guildId')}>
              <input
                className="input"
                placeholder="1234567890123456789"
                inputMode="numeric"
                value={c.guildId}
                onChange={(e) => patch({ guildId: e.target.value.trim() })}
              />
            </Field>
            <div className="rounded-lg bg-black/25 px-3.5 py-2.5 text-[13px]">
              {state.guildName ? (
                <span className="text-emerald-300">
                  {t('wg.watching')} <b className="text-ink">{state.guildName}</b>
                </span>
              ) : (
                <span className="text-muted">{t('wg.notWatching')}</span>
              )}
            </div>
          </Card>

          {/* Welcome message */}
          <Card className="space-y-4">
            <SectionTitle title={t('wg.welcomeTitle')} hint={t('wg.welcomeHint')} />
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.welcomeEnabled} onChange={(v) => patch({ welcomeEnabled: v })} /> {t('wg.welcomeEnabled')}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <Toggle on={c.welcomeDm} onChange={(v) => patch({ welcomeDm: v })} /> {t('wg.welcomeDm')}
              </label>
            </div>
            {!c.welcomeDm && (
              <Field label={t('wg.welcomeChannel')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  inputMode="numeric"
                  value={c.welcomeChannelId}
                  onChange={(e) => patch({ welcomeChannelId: e.target.value.trim() })}
                />
              </Field>
            )}
            <Field label={t('wg.welcomeMessage')}>
              <textarea
                className="input min-h-[80px] resize-y"
                value={c.welcomeMessage}
                onChange={(e) => patch({ welcomeMessage: e.target.value })}
              />
            </Field>
            <button
              className="btn-quiet inline-flex items-center gap-2"
              disabled={!online}
              onClick={() => void window.welcome.testWelcome().then(setState)}
            >
              <Send className="size-4" /> {t('wg.test')}
            </button>
          </Card>

          {/* Anti-raid */}
          <Card className="space-y-4">
            <SectionTitle title={t('wg.raidTitle')} hint={t('wg.raidHint')} />
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <Toggle on={c.raidEnabled} onChange={(v) => patch({ raidEnabled: v })} /> {t('wg.raidEnabled')}
            </label>
            <div className={cx('space-y-4', !c.raidEnabled && 'pointer-events-none opacity-50')}>
              <div className="grid grid-cols-2 gap-4">
                <Field label={t('wg.raidThreshold')}>
                  <input
                    className="input"
                    type="number"
                    min={2}
                    value={c.raidThreshold}
                    onChange={(e) => patch({ raidThreshold: Math.max(2, Number(e.target.value) || 2) })}
                  />
                </Field>
                <Field label={t('wg.raidWindow')}>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={c.raidWindowSec}
                    onChange={(e) => patch({ raidWindowSec: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </Field>
              </div>
              <Field label={t('wg.raidAction')}>
                <Segmented
                  value={c.raidAction}
                  onChange={(v) => patch({ raidAction: v as WgAction })}
                  options={[
                    { value: 'alert', label: t('wg.action.alert') },
                    { value: 'kick', label: t('wg.action.kick') },
                    { value: 'ban', label: t('wg.action.ban') }
                  ]}
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label={t('wg.minAge')}>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={c.minAccountAgeDays}
                    onChange={(e) => patch({ minAccountAgeDays: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
                <Field label={t('wg.alertChannel')}>
                  <input
                    className="input"
                    placeholder="(optionnel)"
                    inputMode="numeric"
                    value={c.alertChannelId}
                    onChange={(e) => patch({ alertChannelId: e.target.value.trim() })}
                  />
                </Field>
              </div>
            </div>
            <div
              className={cx(
                'flex items-center justify-between gap-4 rounded-lg px-3.5 py-2.5 text-[13px]',
                state.raidActive ? 'bg-rose-500/15 text-rose-300' : 'bg-black/25'
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Siren className={cx('size-4', state.raidActive && 'animate-pulse')} />
                {state.raidActive ? t('wg.raidActive') : <span className="text-muted">{t('wg.raidCalm')}</span>}
              </span>
              {state.raidActive && (
                <button
                  className="btn-ghost !px-2 !py-1 text-[11px]"
                  onClick={() => void window.welcome.resetRaid().then(setState)}
                >
                  {t('wg.resetRaid')}
                </button>
              )}
            </div>
          </Card>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            <Stat icon={<UserPlus className="size-4" />} label={t('wg.statJoins')} value={state.recentJoins} />
            <Stat icon={<Bell className="size-4" />} label={t('wg.statGreeted')} value={state.greeted} />
            <Stat icon={<Gavel className="size-4" />} label={t('wg.statActioned')} value={state.actioned} />
          </div>

          <ConsoleBox
            title={t('wg.logs')}
            scrollRef={logRef}
            actions={
              <button
                className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]"
                onClick={() => void window.welcome.clearLogs().then(setState)}
              >
                <Trash2 className="size-3" /> {t('wg.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('wg.logsEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div
                  key={i}
                  className={cx(
                    l.level === 'error' && 'text-rose-400',
                    l.level === 'warn' && 'text-amber-400',
                    l.level === 'love' && 'text-accent'
                  )}
                >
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

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: number }): ReactNode {
  return (
    <Card className="flex items-center gap-3 !py-3">
      <span className="text-accent">{icon}</span>
      <div className="min-w-0">
        <div className="text-[18px] font-bold leading-none text-ink">{value}</div>
        <div className="mt-1 truncate text-[11.5px] text-muted">{label}</div>
      </div>
    </Card>
  )
}
