import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { PlugZap, Users } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Row, Toggle, EmptyState } from '../components/ui'
import type { SbLink, SbState } from '@shared/selfbot'

const EMPTY: SbState = { accounts: [], connections: [], features: [] }

const LINK_STYLE: Record<SbLink, string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

const DOT: Record<SbLink, string> = {
  offline: 'bg-zinc-500',
  connecting: 'bg-amber-400 animate-pulse',
  online: 'bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/60',
  error: 'bg-rose-400'
}

export function SelfbotPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SbState>(EMPTY)

  useEffect(() => {
    void window.selfbot.getState().then(setState)
    return window.selfbot.onEvent(setState)
  }, [])

  const setEnabled = (id: string, on: boolean): void => {
    void window.selfbot.setEnabled(id, on).then(setState)
  }
  const setAccount = (id: string, accountId: string | null): void => {
    void window.selfbot.setAccount(id, accountId).then(setState)
  }

  const accountLabel = (id: string | null): string => {
    if (!id) return t('sb.noAccount')
    const a = state.accounts.find((x) => x.id === id)
    return a ? a.label : id
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <PlugZap className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.selfbot.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('sb.subtitle')}</p>
        </div>
      </header>

      {/* Live shared connections */}
      <Card>
        <SectionTitle title={t('sb.connections')} hint={t('sb.connections.hint')} />
        {state.connections.length === 0 ? (
          <EmptyState icon={<PlugZap className="size-6" />} text={t('sb.noConnection')} />
        ) : (
          <ul className="space-y-2">
            {state.connections.map((c) => (
              <li
                key={c.accountId}
                className="flex items-center gap-3 rounded-xl border border-line/10 bg-black/10 px-3.5 py-2.5"
              >
                <span className={cx('size-2.5 shrink-0 rounded-full', DOT[c.link])} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">
                    {c.label}
                    {c.tag ? <span className="text-faint"> · {c.tag}</span> : ''}
                  </div>
                  {c.link === 'error' && c.error && (
                    <div className="truncate text-[11px] text-rose-300/80" title={c.error}>
                      {c.error}
                    </div>
                  )}
                </div>
                <span className="flex items-center gap-1 text-[11px] text-faint" title={c.users.join(', ')}>
                  <Users className="size-3.5" />
                  {t('sb.usedBy', { n: c.users.length })}
                </span>
                <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1', LINK_STYLE[c.link])}>
                  {t(`sb.link.${c.link}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Switchable features */}
      <Card>
        <SectionTitle title={t('sb.features')} hint={t('sb.features.hint')} />
        {state.features.length === 0 ? (
          <EmptyState icon={<PlugZap className="size-6" />} text={t('sb.noFeature')} />
        ) : (
          <div className="space-y-1">
            {state.features.map((f) => (
              <Row
                key={f.id}
                label={t(f.nameKey)}
                hint={f.link === 'error' && f.error ? f.error : accountLabel(f.accountId)}
              >
                <div className="flex items-center gap-2.5">
                  <span className={cx('size-2.5 shrink-0 rounded-full', DOT[f.link])} title={t(`sb.link.${f.link}`)} />
                  <select
                    className="input !h-8 !py-0 text-[12px]"
                    value={f.accountId ?? ''}
                    onChange={(e) => setAccount(f.id, e.target.value || null)}
                  >
                    <option value="">{t('sb.noAccount')}</option>
                    {state.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                        {a.username ? ` (${a.username})` : ''}
                      </option>
                    ))}
                  </select>
                  <Toggle
                    on={f.enabled}
                    onChange={(v) => setEnabled(f.id, v)}
                    label={t('sb.enable')}
                  />
                </div>
              </Row>
            ))}
          </div>
        )}
      </Card>

      <p className="px-1 text-[11.5px] leading-relaxed text-faint">{t('sb.note')}</p>
    </div>
  )
}
