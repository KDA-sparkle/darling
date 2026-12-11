import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { PhoneCall, Power, Search, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState } from '../components/ui'
import type { CvState } from '@shared/checkvc'

const EMPTY: CvState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  result: null,
  checking: false,
  logs: []
}

const LINK_STYLE: Record<CvState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function CheckVcPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<CvState>(EMPTY)
  const [userId, setUserId] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.checkvc.getState().then(setState)
    return window.checkvc.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const r = state.result

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <PhoneCall className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.checkvc.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('cv.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`cv.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<PhoneCall className="size-6" />} text={t('cv.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('cv.connTitle')} hint={t('cv.connHint')} />
            <Field label={t('cv.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.checkvc.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('cv.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.checkvc.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('cv.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.checkvc.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('cv.connecting') : t('cv.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('cv.checkTitle')} hint={t('cv.checkHint')} />
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label={t('cv.userId')}>
                <input className="input" placeholder="1234567890123456789" value={userId} onChange={(e) => setUserId(e.target.value)} />
              </Field>
              <div className="flex items-end">
                <button className="btn-primary inline-flex items-center gap-2" disabled={!userId.trim() || state.checking} onClick={() => void window.checkvc.check(userId.trim())}>
                  <Search className="size-4" /> {state.checking ? t('cv.checking') : t('cv.check')}
                </button>
              </div>
            </div>
            {r && (
              <div className={cx('rounded-lg border p-4', r.inVoice ? 'border-emerald-400/30 bg-emerald-500/5' : 'border-line/10 bg-base/40')}>
                <div className="text-[13.5px] font-semibold text-ink">{r.userTag ?? r.userId}</div>
                {r.inVoice ? (
                  <div className="mt-1 text-[12.5px] text-emerald-300">{t('cv.inVoice', { channel: r.channelName ?? '?', guild: r.guildName ?? '?' })}</div>
                ) : (
                  <div className="mt-1 text-[12.5px] text-muted">{t('cv.notInVoice')}</div>
                )}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('cv.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.checkvc.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('cv.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('cv.logEmpty')}</span>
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
