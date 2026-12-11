import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Smile, Power, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import type { ArState, ArMode } from '@shared/autoreact'

const EMPTY: ArState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { enabled: false, mode: 'mirror', emojis: ['👍'], guildId: '', channelIds: [], targetUserId: '', delaySeconds: 0, ignoreBots: true },
  reactions: 0,
  logs: []
}

const LINK_STYLE: Record<ArState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function AutoReactPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<ArState>(EMPTY)
  const [emojis, setEmojis] = useState('')
  const [channels, setChannels] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.autoreact.getState().then((s) => {
      setState(s)
      setEmojis(s.config.emojis.join(', '))
      setChannels(s.config.channelIds.join(', '))
    })
    return window.autoreact.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config

  const setConfig = (patch: Parameters<typeof window.autoreact.setConfig>[0]): void => {
    void window.autoreact.setConfig(patch).then(setState)
  }
  const commitEmojis = (): void => {
    const list = emojis.split(',').map((e) => e.trim()).filter(Boolean).slice(0, 5)
    setConfig({ emojis: list.length ? list : ['👍'] })
  }
  const commitChannels = (): void => {
    const list = channels.split(',').map((e) => e.trim()).filter(Boolean)
    setConfig({ channelIds: list })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Smile className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.autoreact.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ar.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ar.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Smile className="size-6" />} text={t('ar.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('ar.connTitle')} hint={t('ar.connHint')} />
            <Field label={t('ar.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.autoreact.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('ar.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.autoreact.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('ar.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.autoreact.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('ar.connecting') : t('ar.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
              {online && <span className="text-[12px] text-muted">{t('ar.reactions')}: {state.reactions}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('ar.cfgTitle')} hint={t('ar.cfgHint')} />
            <Row label={t('ar.enabled')} hint={t('ar.enabledHint')}>
              <Toggle on={c.enabled} onChange={(v) => setConfig({ enabled: v })} />
            </Row>
            <Field label={t('ar.mode')} hint={c.mode === 'mirror' ? t('ar.modeMirrorHint') : t('ar.modeTargetHint')}>
              <Segmented<ArMode>
                value={c.mode}
                onChange={(v) => setConfig({ mode: v })}
                options={[
                  { value: 'mirror', label: t('ar.modeMirror') },
                  { value: 'target', label: t('ar.modeTarget') }
                ]}
              />
            </Field>
            <Field label={t('ar.emojis')} hint={t('ar.emojisHint')}>
              <input className="input" placeholder="👍, 👀, <:name:123…>" value={emojis} onChange={(e) => setEmojis(e.target.value)} onBlur={commitEmojis} />
            </Field>
            <Field label={t('ar.guild')} hint={t('ar.guildHint')}>
              <input className="input" placeholder="1234567890123456789" inputMode="numeric" value={c.guildId} onChange={(e) => setConfig({ guildId: e.target.value.trim() })} />
            </Field>
            {c.mode === 'target' && (
              <Field label={t('ar.target')} hint={t('ar.targetHint')}>
                <input className="input" placeholder="1234567890123456789" inputMode="numeric" value={c.targetUserId} onChange={(e) => setConfig({ targetUserId: e.target.value.trim() })} />
              </Field>
            )}
            <Field label={t('ar.channels')} hint={t('ar.channelsHint')}>
              <input className="input" placeholder="123…, 456…" value={channels} onChange={(e) => setChannels(e.target.value)} onBlur={commitChannels} />
            </Field>
            <div className="grid grid-cols-[160px_1fr] items-center gap-3">
              <Field label={t('ar.delay')}>
                <input className="input" type="number" min={0} value={c.delaySeconds} onChange={(e) => setConfig({ delaySeconds: Math.max(0, Number(e.target.value) || 0) })} />
              </Field>
            </div>
            <Row label={t('ar.ignoreBots')} hint={t('ar.ignoreBotsHint')}>
              <Toggle on={c.ignoreBots} onChange={(v) => setConfig({ ignoreBots: v })} />
            </Row>
          </Card>

          <ConsoleBox
            title={t('ar.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.autoreact.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('ar.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('ar.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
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
