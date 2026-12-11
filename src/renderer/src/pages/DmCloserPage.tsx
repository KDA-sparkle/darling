import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { DoorOpen, Power, Plus, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, Segmented, ConsoleBox, EmptyState } from '../components/ui'
import type { DcAction, DcState } from '@shared/dmcloser'

const EMPTY: DcState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  action: 'close',
  entries: [],
  closed: 0,
  logs: []
}

const LINK_STYLE: Record<DcState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function DmCloserPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<DcState>(EMPTY)
  const [uid, setUid] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.dmcloser.getState().then(setState)
    return window.dmcloser.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'

  const add = (): void => {
    const v = uid.trim()
    if (!v) return
    void window.dmcloser.addEntry(v).then(setState)
    setUid('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <DoorOpen className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.dmcloser.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('dc.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`dc.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<DoorOpen className="size-6" />} text={t('dc.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('dc.connTitle')} hint={t('dc.connHint')} />
            <Field label={t('dc.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.dmcloser.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('dc.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.dmcloser.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('dc.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.dmcloser.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('dc.connecting') : t('dc.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-semibold text-ink">{t('dc.master')}</div>
                <div className="mt-0.5 text-[12px] text-muted">{t('dc.masterHint')}</div>
              </div>
              <Toggle on={state.enabled} onChange={(v) => void window.dmcloser.setEnabled(v).then(setState)} label={t('dc.master')} />
            </div>
            <Field label={t('dc.action')}>
              <Segmented
                value={state.action}
                onChange={(v) => void window.dmcloser.setAction(v as DcAction).then(setState)}
                options={[
                  { value: 'close', label: t('dc.actionClose') },
                  { value: 'block', label: t('dc.actionBlock') }
                ]}
              />
            </Field>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={`${t('dc.list')} (${state.entries.length})`} hint={t('dc.listHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                inputMode="numeric"
                value={uid}
                onChange={(e) => setUid(e.target.value.trim())}
                onKeyDown={(e) => e.key === 'Enter' && add()}
              />
              <button className="btn-primary inline-flex items-center gap-1" disabled={!uid.trim()} onClick={add}>
                <Plus className="size-4" /> {t('dc.add')}
              </button>
            </div>
            {state.entries.length === 0 ? (
              <p className="text-[12.5px] text-faint">{t('dc.listEmpty')}</p>
            ) : (
              <div className="space-y-1">
                {state.entries.map((e) => (
                  <div key={e.id} className="group flex items-center gap-2 py-1 text-[13px]">
                    <span className="truncate text-ink">{e.username ?? e.id}</span>
                    <span className="truncate text-faint">{e.username ? e.id : ''}</span>
                    <button
                      className="btn-ghost ml-auto !px-2 !py-0.5 text-[11px]"
                      disabled={!online}
                      title={t('dc.closeNow')}
                      onClick={() => void window.dmcloser.closeNow(e.id).then(setState)}
                    >
                      <X className="size-3.5" />
                    </button>
                    <button
                      className="btn-ghost !px-1.5 !py-0.5 hover:!text-danger"
                      onClick={() => void window.dmcloser.removeEntry(e.id).then(setState)}
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="text-[12px] text-muted">{t('dc.closed')}: <b className="text-ink">{state.closed}</b></div>
          </Card>

          <ConsoleBox
            title={t('dc.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.dmcloser.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('dc.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('dc.logEmpty')}</span>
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
