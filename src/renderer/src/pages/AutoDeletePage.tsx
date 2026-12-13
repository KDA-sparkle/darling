import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Trash2, Power, Plus } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { AD_DEFAULT_CONFIG, type AdConfig, type AdState } from '@shared/autodelete'

const EMPTY: AdState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...AD_DEFAULT_CONFIG },
  deletedCount: 0,
  pending: 0,
  logs: []
}

const LINK_STYLE: Record<AdState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function AutoDeletePage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<AdState>(EMPTY)
  const [ovChannel, setOvChannel] = useState('')
  const [ovSeconds, setOvSeconds] = useState('30')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.autodelete.getState().then(setState)
    return window.autodelete.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (p: Partial<AdConfig>): void => {
    void window.autodelete.setConfig(p).then(setState)
  }

  const addOverride = (): void => {
    const id = ovChannel.trim()
    const secs = Math.max(0, Number(ovSeconds) || 0)
    if (!/^\d{5,}$/.test(id)) return
    patch({ overrides: [...c.overrides.filter((o) => o.channelId !== id), { channelId: id, seconds: secs }] })
    setOvChannel('')
    setOvSeconds('30')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Trash2 className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.autodelete.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ad.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ad.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Trash2 className="size-6" />} text={t('ad.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('ad.connTitle')} hint={t('ad.connHint')} />
            <Field label={t('ad.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.autodelete.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('ad.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.autodelete.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('ad.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.autodelete.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('ad.connecting') : t('ad.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('ad.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('ad.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.autodelete.setEnabled(v).then(setState)} label={t('ad.master')} />
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('ad.cfgTitle')} hint={t('ad.cfgHint')} />
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('ad.seconds')} hint={t('ad.secondsHint')}>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={c.seconds}
                  onChange={(e) => patch({ seconds: Math.max(0, Number(e.target.value) || 0) })}
                />
              </Field>
              <label className="flex items-end gap-2 pb-2 text-[13px] text-ink">
                <Toggle on={c.keepAttachments} onChange={(v) => patch({ keepAttachments: v })} /> {t('ad.keepAttachments')}
              </label>
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('ad.overrides')} hint={t('ad.overridesHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder={t('ad.channelId')}
                value={ovChannel}
                onChange={(e) => setOvChannel(e.target.value.replace(/\D/g, ''))}
              />
              <input
                className="input w-24"
                type="number"
                min={0}
                value={ovSeconds}
                onChange={(e) => setOvSeconds(e.target.value)}
              />
              <button className="btn-primary inline-flex items-center gap-1" disabled={!/^\d{5,}$/.test(ovChannel.trim())} onClick={addOverride}>
                <Plus className="size-4" /> {t('ad.add')}
              </button>
            </div>
            <div className="space-y-1">
              {c.overrides.length === 0 ? (
                <span className="text-[12px] text-faint">{t('ad.overridesEmpty')}</span>
              ) : (
                c.overrides.map((o) => (
                  <div key={o.channelId} className="group flex items-center gap-2 py-1 text-[13px]">
                    <span className="truncate font-mono text-ink">{o.channelId}</span>
                    <span className="text-muted">· {o.seconds}s</span>
                    <button
                      className="btn-ghost ml-auto !px-1.5 !py-0.5 opacity-0 transition hover:!text-danger group-hover:opacity-100"
                      onClick={() => patch({ overrides: c.overrides.filter((x) => x.channelId !== o.channelId) })}
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>

          <ConsoleBox
            title={`${t('ad.log')} · ${state.deletedCount}${state.pending ? ` (${state.pending} ${t('ad.pending')})` : ''}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.autodelete.clearLog().then(setState)}>
                {t('ad.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('ad.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  <span className="text-ink">{l.preview || '[vide]'}</span> <span className="text-faint">· {l.seconds}s</span>
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
