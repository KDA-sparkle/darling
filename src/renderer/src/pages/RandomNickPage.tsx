import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Tag, Power, Dices } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Toggle, Field, ConsoleBox, EmptyState } from '../components/ui'
import { RN_DEFAULT_CONFIG, RN_THEMES, type RnConfig, type RnState } from '@shared/randomnick'

const EMPTY: RnState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  enabled: false,
  config: { ...RN_DEFAULT_CONFIG },
  lastNick: null,
  rolledCount: 0,
  logs: []
}

const LINK_STYLE: Record<RnState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function RandomNickPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<RnState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.randomnick.getState().then(setState)
    return window.randomnick.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const c = state.config
  const patch = (p: Partial<RnConfig>): void => {
    void window.randomnick.setConfig(p).then(setState)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Tag className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.randomnick.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('rn.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`rn.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Tag className="size-6" />} text={t('rn.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('rn.connTitle')} hint={t('rn.connHint')} />
            <Field label={t('rn.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.randomnick.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('rn.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.randomnick.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('rn.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.randomnick.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('rn.connecting') : t('rn.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-4">
            <SectionTitle title={t('rn.cfgTitle')} hint={t('rn.cfgHint')} />
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('rn.theme')}>
                <select className="input" value={c.theme} onChange={(e) => patch({ theme: e.target.value as RnConfig['theme'] })}>
                  {RN_THEMES.map((th) => (
                    <option key={th} value={th}>
                      {t(`rn.theme.${th}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('rn.target')}>
                <select className="input" value={c.target} onChange={(e) => patch({ target: e.target.value })}>
                  <option value="all">{t('rn.target.all')}</option>
                  {state.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={t('rn.rotate')} hint={t('rn.rotateHint')}>
              <input
                className="input"
                type="number"
                min={0}
                value={c.rotateMinutes}
                onChange={(e) => patch({ rotateMinutes: Math.max(0, Number(e.target.value) || 0) })}
              />
            </Field>
            <div className="flex items-center gap-3">
              <button
                className="btn-primary inline-flex items-center gap-2"
                disabled={!online}
                onClick={() => void window.randomnick.rollNow().then(setState)}
              >
                <Dices className="size-4" /> {t('rn.rollNow')}
              </button>
              {state.lastNick && (
                <span className="text-[13px] text-muted">
                  {t('rn.last')} <b className="text-ink">{state.lastNick}</b>
                </span>
              )}
            </div>
          </Card>

          <Card className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">{t('rn.master')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{t('rn.masterHint')}</div>
            </div>
            <Toggle on={state.enabled} onChange={(v) => void window.randomnick.setEnabled(v).then(setState)} label={t('rn.master')} />
          </Card>

          <ConsoleBox
            title={`${t('rn.log')} · ${state.rolledCount}`}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.randomnick.clearLog().then(setState)}>
                {t('rn.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('rn.logEmpty')}</span>
            ) : (
              state.logs.map((l, i) => (
                <div key={i} className={cx(!l.ok && 'text-faint')}>
                  <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
                  <b className="text-ink">{l.nick}</b> → {l.guild} {l.ok ? '✓' : '·'}
                </div>
              ))
            )}
          </ConsoleBox>
        </>
      )}
    </div>
  )
}
