import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Headphones, Video, MonitorPlay, Power, LogIn, LogOut, Trash2, Circle } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { VmFlag, VmState } from '@shared/voicemanager'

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
  logs: []
}

const LINK_STYLE: Record<VmState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function VoiceManager(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<VmState>(EMPTY)
  const [channel, setChannel] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.voicemanager.getState().then(setState)
    const off = window.voicemanager.onEvent(setState)
    return off
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const setFlag = (flag: VmFlag, on: boolean): void => {
    void window.voicemanager.setFlag(flag, on).then(setState)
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
