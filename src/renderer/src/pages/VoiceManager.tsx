import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  Headphones,
  Video,
  MonitorPlay,
  Power,
  LogIn,
  LogOut,
  Trash2,
  Circle,
  Clock,
  History,
  Users,
  RefreshCw,
  UserCheck
} from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import { VM_DEFAULT_AUTOMATION, VM_TIMERS, type VmFlag, type VmState } from '@shared/voicemanager'

const EMPTY: VmState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  inVoice: false,
  channelId: null,
  channelName: null,
  guildName: null,
  mute: false,
  deaf: false,
  stream: false,
  video: false,
  totalSeconds: 0,
  sessionStart: null,
  sessions: [],
  participants: [],
  automation: { ...VM_DEFAULT_AUTOMATION },
  secondaryIds: [],
  secondaries: [],
  logs: []
}

const LINK_STYLE: Record<VmState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}h ${m}m ${sec}s`
  if (m > 0) return `${m}m ${sec}s`
  return `${sec}s`
}

export function VoiceManager(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<VmState>(EMPTY)
  const [channel, setChannel] = useState('')
  const [now, setNow] = useState(Date.now())
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.voicemanager.getState().then(setState)
    const off = window.voicemanager.onEvent(setState)
    return off
  }, [])

  // Live clock tick while in a session.
  useEffect(() => {
    if (state.sessionStart == null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [state.sessionStart])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const a = state.automation

  const setFlag = (flag: VmFlag, on: boolean): void => {
    void window.voicemanager.setFlag(flag, on).then(setState)
  }
  const setAuto = (patch: Partial<VmState['automation']>): void => {
    void window.voicemanager.setAutomation(patch).then(setState)
  }

  const sessionSec = state.sessionStart != null ? (now - state.sessionStart) / 1000 : 0
  const liveTotal = state.totalSeconds + sessionSec

  const toggleSecondary = (id: string): void => {
    const next = state.secondaryIds.includes(id)
      ? state.secondaryIds.filter((x) => x !== id)
      : [...state.secondaryIds, id]
    void window.voicemanager.setSecondaries(next).then(setState)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Mic className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.voicemanager.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('vm.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`vm.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Mic className="size-6" />} text={t('vm.noAccounts')} />
        </Card>
      ) : (
        <>
          {/* Account + connection */}
          <Card className="space-y-4">
            <SectionTitle title={t('vm.connTitle')} hint={t('vm.connHint')} />
            <Field label={t('vm.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.voicemanager.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('vm.accountPlaceholder')}</option>
                {state.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label}
                    {acc.username ? ` (${acc.username})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex items-center gap-3">
              {online ? (
                <button
                  className="btn-quiet inline-flex items-center gap-2"
                  onClick={() => void window.voicemanager.disconnect().then(setState)}
                >
                  <Power className="size-4" /> {t('vm.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.voicemanager.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('vm.connecting') : t('vm.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          {/* Voice channel */}
          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('vm.chTitle')} hint={t('vm.chHint')} />
            <Field label={t('vm.channelId')}>
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  placeholder="1234567890123456789"
                  inputMode="numeric"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value.trim())}
                />
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!channel}
                  onClick={() => channel && void window.voicemanager.join(channel).then(setState)}
                >
                  <LogIn className="size-4" /> {t('vm.join')}
                </button>
                <button
                  className="btn-quiet inline-flex items-center gap-2"
                  disabled={!state.inVoice}
                  onClick={() => void window.voicemanager.leave().then(setState)}
                >
                  <LogOut className="size-4" /> {t('vm.leave')}
                </button>
              </div>
            </Field>

            <div className="rounded-lg bg-black/25 px-3.5 py-2.5 text-[13px]">
              {state.inVoice ? (
                <span className="inline-flex items-center gap-2 text-emerald-300">
                  <Circle className="size-2.5 fill-current" />
                  {t('vm.inChannel')} <b className="text-ink">{state.channelName}</b>
                  {state.guildName ? <span className="text-muted">· {state.guildName}</span> : null}
                </span>
              ) : (
                <span className="text-muted">{t('vm.notInChannel')}</span>
              )}
            </div>
          </Card>

          {/* Voice toggles */}
          <Card className={cx('space-y-1', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('vm.flags')} hint={t('vm.flagsHint')} />
            <FlagRow icon={<MicOff className="size-4" />} label={t('vm.mute')} on={state.mute} onChange={(v) => setFlag('mute', v)} />
            <FlagRow icon={<Headphones className="size-4" />} label={t('vm.deaf')} on={state.deaf} onChange={(v) => setFlag('deaf', v)} />
            <FlagRow icon={<MonitorPlay className="size-4" />} label={t('vm.stream')} on={state.stream} onChange={(v) => setFlag('stream', v)} />
            <FlagRow icon={<Video className="size-4" />} label={t('vm.camera')} on={state.video} onChange={(v) => setFlag('video', v)} />
          </Card>

          {/* Telemetry */}
          <Card className="space-y-4">
            <SectionTitle title={t('vm.teleTitle')} hint={t('vm.teleHint')} />
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-lg bg-black/25 px-3.5 py-3">
                <div className="inline-flex items-center gap-2 text-[11.5px] text-muted">
                  <Clock className="size-3.5" /> {t('vm.sessionTime')}
                </div>
                <div className="mt-1 text-[18px] font-bold text-sky-300">{fmtDuration(sessionSec)}</div>
              </div>
              <div className="rounded-lg bg-black/25 px-3.5 py-3">
                <div className="inline-flex items-center gap-2 text-[11.5px] text-muted">
                  <History className="size-3.5" /> {t('vm.totalTime')}
                </div>
                <div className="mt-1 text-[18px] font-bold text-fuchsia-300">{fmtDuration(liveTotal)}</div>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
                {t('vm.history')}
              </span>
              {state.sessions.length > 0 && (
                <button
                  className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]"
                  onClick={() => void window.voicemanager.clearHistory().then(setState)}
                >
                  <Trash2 className="size-3" /> {t('vm.clearHistory')}
                </button>
              )}
            </div>
            {state.sessions.length === 0 ? (
              <p className="text-[12.5px] text-faint">{t('vm.historyEmpty')}</p>
            ) : (
              <div className="space-y-1">
                {[...state.sessions]
                  .slice(-8)
                  .reverse()
                  .map((s, i) => (
                    <div key={i} className="flex items-center gap-2 text-[12.5px]">
                      <span className="text-faint">{new Date(s.endedAt).toLocaleString()}</span>
                      <span className="truncate text-ink">#{s.channelName}</span>
                      {s.guildName && <span className="truncate text-muted">· {s.guildName}</span>}
                      <span className="ml-auto shrink-0 font-semibold text-sky-300">{fmtDuration(s.seconds)}</span>
                    </div>
                  ))}
              </div>
            )}
          </Card>

          {/* Participants */}
          <Card className="space-y-3">
            <SectionTitle title={`${t('vm.participants')} (${state.participants.length})`} hint={t('vm.participantsHint')} />
            {state.participants.length === 0 ? (
              <p className="text-[12.5px] text-faint">{t('vm.participantsEmpty')}</p>
            ) : (
              <div className="space-y-1">
                {state.participants.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 py-1 text-[13px]">
                    <Circle className={cx('size-2 fill-current', p.bot ? 'text-amber-400' : 'text-emerald-400')} />
                    <span className="truncate text-ink">{p.name}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-faint">
                      {p.mute && <MicOff className="size-3.5 text-rose-400" />}
                      {p.deaf && <Headphones className="size-3.5 text-orange-400" />}
                      {p.stream && <MonitorPlay className="size-3.5 text-fuchsia-400" />}
                      {p.video && <Video className="size-3.5 text-sky-400" />}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Automation */}
          <Card className="space-y-4">
            <SectionTitle title={t('vm.autoTitle')} hint={t('vm.autoHint')} />
            <div className="space-y-1">
              <FlagRow icon={<RefreshCw className="size-4" />} label={t('vm.autoReconnect')} on={a.autoReconnect} onChange={(v) => setAuto({ autoReconnect: v })} />
              <FlagRow icon={<LogOut className="size-4" />} label={t('vm.leaveAlone')} on={a.leaveWhenAlone} onChange={(v) => setAuto({ leaveWhenAlone: v })} />
              <FlagRow icon={<UserCheck className="size-4" />} label={t('vm.autoFollow')} on={a.autoFollow} onChange={(v) => setAuto({ autoFollow: v })} />
            </div>
            {a.autoFollow && (
              <Field label={t('vm.followTarget')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  inputMode="numeric"
                  value={a.followTargetId}
                  onChange={(e) => setAuto({ followTargetId: e.target.value.trim() })}
                />
              </Field>
            )}
            <Field label={t('vm.disconnectTimer')}>
              <Segmented
                value={String(a.disconnectMinutes)}
                onChange={(v) => setAuto({ disconnectMinutes: Number(v) })}
                options={VM_TIMERS.map((m) => ({
                  value: String(m),
                  label: m === 0 ? t('vm.timerOff') : `${m} min`
                }))}
              />
            </Field>
          </Card>

          {/* Multi-account */}
          <Card className="space-y-4">
            <SectionTitle title={t('vm.multiTitle')} hint={t('vm.multiHint')} />
            <div className="flex flex-wrap gap-2">
              {state.accounts
                .filter((acc) => acc.id !== state.accountId)
                .map((acc) => {
                  const on = state.secondaryIds.includes(acc.id)
                  return (
                    <button
                      key={acc.id}
                      onClick={() => toggleSecondary(acc.id)}
                      className={cx(
                        'rounded-full border px-3 py-1 text-[12.5px] transition',
                        on ? 'border-accent/50 bg-accent/15 text-ink' : 'border-line/10 text-muted hover:text-ink'
                      )}
                    >
                      {acc.label}
                      {acc.username ? ` (${acc.username})` : ''}
                    </button>
                  )
                })}
              {state.accounts.filter((acc) => acc.id !== state.accountId).length === 0 && (
                <span className="text-[12.5px] text-faint">{t('vm.multiNoExtra')}</span>
              )}
            </div>
            <div className="flex gap-2">
              <button
                className="btn-primary inline-flex items-center gap-2"
                disabled={state.secondaryIds.length === 0 || !state.inVoice}
                title={!state.inVoice ? t('vm.multiNeedChannel') : undefined}
                onClick={() => void window.voicemanager.joinAll().then(setState)}
              >
                <LogIn className="size-4" /> {t('vm.joinAll')}
              </button>
              <button
                className="btn-quiet inline-flex items-center gap-2"
                disabled={state.secondaryIds.length === 0}
                onClick={() => void window.voicemanager.leaveAll().then(setState)}
              >
                <LogOut className="size-4" /> {t('vm.leaveAll')}
              </button>
            </div>
            {state.secondaries.length > 0 && (
              <div className="space-y-1">
                {state.secondaries.map((s) => (
                  <div key={s.id} className="flex items-center gap-2 py-1 text-[13px]">
                    <Users className="size-3.5 text-faint" />
                    <span className="truncate text-ink">{s.label}</span>
                    <span
                      className={cx(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10.5px] ring-1',
                        LINK_STYLE[s.link]
                      )}
                    >
                      {s.inVoice ? (s.channelName ?? t('vm.scInVoice')) : t(`vm.link.${s.link}`)}
                    </span>
                    <button
                      className="btn-ghost ml-auto !px-2 !py-0.5 text-[11px]"
                      disabled={!s.inVoice}
                      onClick={() => void window.voicemanager.leaveSecondary(s.id).then(setState)}
                    >
                      {t('vm.leave')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('vm.logs')}
            scrollRef={logRef}
            actions={
              <button
                className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]"
                onClick={() => void window.voicemanager.clearLogs().then(setState)}
              >
                <Trash2 className="size-3" /> {t('vm.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('vm.logsEmpty')}</span>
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

function FlagRow({
  icon,
  label,
  on,
  onChange
}: {
  icon: ReactNode
  label: string
  on: boolean
  onChange: (v: boolean) => void
}): ReactNode {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="inline-flex items-center gap-2 text-[13.5px] text-ink">
        <span className="text-accent">{icon}</span>
        {label}
      </span>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  )
}
