import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { ShieldCheck, Power, RefreshCw, Check, ShieldOff, KeyRound } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { SG_DEFAULT_CONFIG, type SgConfig, type SgState } from '@shared/sessionguard'

const EMPTY: SgState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  enabled: false,
  config: { ...SG_DEFAULT_CONFIG },
  trusted: [],
  sessions: [],
  history: [],
  pendingMfa: false,
  logs: []
}

const LINK_STYLE: Record<SgState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function SessionGuardPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SgState>(EMPTY)
  const [mfaCode, setMfaCode] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.sessionguard.getState().then(setState)
    return window.sessionguard.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (x: Partial<SgConfig>): void => {
    void window.sessionguard.setConfig(x).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <ShieldCheck className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.sessionguard.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sg.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`sg.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldCheck className="size-6" />} text={t('sg.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('sg.connTitle')} hint={t('sg.connHint')} />
            <Field label={t('sg.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.sessionguard.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('sg.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.sessionguard.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('sg.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.sessionguard.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('sg.connecting') : t('sg.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[13px] font-semibold text-ink">{t('sg.master')}</div>
                <div className="mt-0.5 text-[12px] text-muted">{t('sg.masterHint')}</div>
              </div>
              <Toggle on={state.enabled} onChange={(v) => void window.sessionguard.setEnabled(v).then(setState)} label={t('sg.master')} />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px]">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-line px-3 py-2">
                <div>
                  <div className="text-[13px] font-medium text-ink">{t('sg.enforce')}</div>
                  <div className="mt-0.5 text-[12px] text-muted">{c.enforce ? t('sg.enforceOn') : t('sg.enforceOff')}</div>
                </div>
                <Toggle on={c.enforce} onChange={(v) => patch({ enforce: v })} label={t('sg.enforce')} />
              </div>
              <Field label={t('sg.interval')}>
                <input
                  className="input"
                  type="number"
                  min={10}
                  value={c.interval}
                  onChange={(e) => patch({ interval: Math.max(10, Number(e.target.value) || 10) })}
                />
              </Field>
            </div>
            {c.enforce && <p className="text-[12px] text-amber-400">{t('sg.enforceWarn')}</p>}
          </Card>

          {state.pendingMfa && (
            <Card className="space-y-3 border-amber-500/40 bg-amber-500/[0.04]">
              <SectionTitle title={t('sg.mfaTitle')} hint={t('sg.mfaHint')} />
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  value={mfaCode}
                  placeholder={t('sg.mfaPh')}
                  onChange={(e) => setMfaCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && mfaCode.trim()) {
                      void window.sessionguard.submitMfa(mfaCode.trim()).then(setState)
                      setMfaCode('')
                    }
                  }}
                />
                <button
                  className="btn-primary inline-flex items-center gap-1.5"
                  disabled={!mfaCode.trim()}
                  onClick={() => {
                    void window.sessionguard.submitMfa(mfaCode.trim()).then(setState)
                    setMfaCode('')
                  }}
                >
                  <KeyRound className="size-4" /> {t('sg.mfaSend')}
                </button>
              </div>
            </Card>
          )}

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <SectionTitle title={t('sg.sessionsTitle')} hint={`${state.sessions.length}`} />
              <div className="flex items-center gap-2">
                {state.sessions.length > 0 && (
                  <>
                    <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => void window.sessionguard.trustAll().then(setState)}>
                      {t('sg.trustAll')}
                    </button>
                    <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => void window.sessionguard.untrustAll().then(setState)}>
                      {t('sg.untrustAll')}
                    </button>
                  </>
                )}
                <button
                  className="btn-quiet inline-flex items-center gap-1.5 !py-1.5"
                  disabled={!online}
                  onClick={() => void window.sessionguard.listSessions().then(setState)}
                >
                  <RefreshCw className="size-4" /> {t('sg.refresh')}
                </button>
              </div>
            </div>
            {state.sessions.length === 0 ? (
              <EmptyState icon={<ShieldCheck className="size-6" />} text={online ? t('sg.sessionsEmpty') : t('sg.sessionsOffline')} />
            ) : (
              <div className="divide-y divide-line">
                {state.sessions.map((s) => (
                  <div key={s.hash} className="flex items-center gap-3 py-2.5">
                    <span
                      className={cx(
                        'rounded-full px-2 py-0.5 text-[11px] font-medium ring-1',
                        s.trusted ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25' : 'bg-amber-500/15 text-amber-300 ring-amber-400/25'
                      )}
                    >
                      {s.current ? t('sg.current') : s.trusted ? t('sg.trusted') : t('sg.unknown')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-ink">
                        {s.platform} · {s.os} · {s.location}
                        {s.client ? ` (${s.client})` : ''}
                      </div>
                      <div className="truncate font-mono text-[11px] text-faint">{s.hash.slice(0, 20)}…</div>
                    </div>
                    {!s.current &&
                      (s.trusted ? (
                        <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px]" onClick={() => void window.sessionguard.untrust(s.hash).then(setState)}>
                          <ShieldOff className="size-3.5" /> {t('sg.untrust')}
                        </button>
                      ) : (
                        <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px]" onClick={() => void window.sessionguard.trust(s.hash).then(setState)}>
                          <Check className="size-3.5" /> {t('sg.trust')}
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {state.history.length > 0 && (
            <Card className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <SectionTitle title={t('sg.historyTitle')} />
                <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => void window.sessionguard.clearHistory().then(setState)}>
                  {t('sg.clearHistory')}
                </button>
              </div>
              <div className="space-y-1 text-[12px]">
                {state.history.slice(0, 15).map((h, i) => (
                  <div key={i} className="truncate text-muted">
                    <span className="text-faint">{new Date(h.at).toLocaleString()} </span>
                    <b className="text-ink">{h.action}</b> · {h.desc}
                  </div>
                ))}
              </div>
            </Card>
          )}

          <ConsoleBox
            title={t('sg.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.sessionguard.clearLog().then(setState)}>
                {t('sg.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('sg.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div
                  key={i}
                  className={cx(l.level === 'error' && 'text-rose-400', l.level === 'alert' && 'text-amber-400', l.level === 'done' && 'text-emerald-400')}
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
