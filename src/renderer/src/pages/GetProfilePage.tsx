import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { FolderOpen, ImageDown, Power, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Row, Toggle } from '../components/ui'
import type { PfState } from '@shared/getprofile'

const EMPTY: PfState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { showBanner: true, showBadges: true, showBio: true, showDates: true },
  result: null,
  rendering: false,
  logs: []
}

const LINK_STYLE: Record<PfState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function GetProfilePage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<PfState>(EMPTY)
  const [userId, setUserId] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.getprofile.getState().then(setState)
    return window.getprofile.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config
  const setCfg = (patch: Partial<PfState['config']>): void => void window.getprofile.setConfig(patch).then(setState)
  const r = state.result

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ImageDown className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.getprofile.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('pf.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`pf.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<ImageDown className="size-6" />} text={t('pf.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('pf.connTitle')} hint={t('pf.connHint')} />
            <Field label={t('pf.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.getprofile.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('pf.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.getprofile.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('pf.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.getprofile.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('pf.connecting') : t('pf.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-2">
            <SectionTitle title={t('pf.cfgTitle')} hint={t('pf.cfgHint')} />
            <div className="divide-y divide-line/[0.06]">
              <Row label={t('pf.showBanner')}>
                <Toggle on={cfg.showBanner} onChange={(v) => setCfg({ showBanner: v })} />
              </Row>
              <Row label={t('pf.showBadges')}>
                <Toggle on={cfg.showBadges} onChange={(v) => setCfg({ showBadges: v })} />
              </Row>
              <Row label={t('pf.showBio')}>
                <Toggle on={cfg.showBio} onChange={(v) => setCfg({ showBio: v })} />
              </Row>
              <Row label={t('pf.showDates')}>
                <Toggle on={cfg.showDates} onChange={(v) => setCfg({ showDates: v })} />
              </Row>
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('pf.renderTitle')} hint={t('pf.renderHint')} />
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label={t('pf.userId')}>
                <input
                  className="input"
                  placeholder="1234567890123456789"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && userId.trim() && void window.getprofile.render(userId.trim())}
                />
              </Field>
              <div className="flex items-end">
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!userId.trim() || state.rendering}
                  onClick={() => void window.getprofile.render(userId.trim())}
                >
                  <ImageDown className="size-4" /> {state.rendering ? t('pf.rendering') : t('pf.render')}
                </button>
              </div>
            </div>

            {r && (
              <div className="space-y-2">
                <img src={r.dataUrl} className="w-full max-w-[600px] rounded-xl border border-line/10" />
                <div className="flex items-center gap-3">
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.getprofile.reveal()}>
                    <FolderOpen className="size-4" /> {t('pf.reveal')}
                  </button>
                  <span className="truncate font-mono text-[11px] text-faint">{t('pf.savedTo', { path: r.filePath })}</span>
                </div>
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('pf.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.getprofile.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('pf.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('pf.logEmpty')}</span>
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
