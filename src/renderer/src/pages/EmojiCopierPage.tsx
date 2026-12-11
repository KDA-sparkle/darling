import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Copy, Power, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox, EmptyState, Segmented } from '../components/ui'
import type { EcMode, EcState } from '@shared/emojicopier'

const EMPTY: EcState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  guilds: [],
  copying: false,
  progress: null,
  logs: []
}

const LINK_STYLE: Record<EcState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function EmojiCopierPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<EcState>(EMPTY)
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [mode, setMode] = useState<EcMode>('all')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.emojicopier.getState().then(setState)
    return window.emojicopier.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const p = state.progress
  const pct = p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Copy className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.emojicopier.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ec.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ec.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Copy className="size-6" />} text={t('ec.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('ec.connTitle')} hint={t('ec.connHint')} />
            <Field label={t('ec.account')}>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.emojicopier.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('ec.accountPlaceholder')}</option>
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
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.emojicopier.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('ec.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.emojicopier.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('ec.connecting') : t('ec.connect')}
                </button>
              )}
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className={cx('space-y-4', !online && 'pointer-events-none opacity-50')}>
            <SectionTitle title={t('ec.copyTitle')} hint={t('ec.copyHint')} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('ec.source')}>
                <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="">{t('ec.sourcePlaceholder')}</option>
                  {state.guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.emojiCount})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('ec.target')}>
                <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">{t('ec.targetPlaceholder')}</option>
                  {state.guilds.map((g) => (
                    <option key={g.id} value={g.id} disabled={!g.canManage}>
                      {g.name}
                      {g.canManage ? '' : t('ec.noManage')}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={t('ec.mode')}>
              <Segmented
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'all', label: t('ec.modeAll') },
                  { value: 'static', label: t('ec.modeStatic') },
                  { value: 'animated', label: t('ec.modeAnimated') }
                ]}
              />
            </Field>
            <div className="flex items-center gap-3">
              {state.copying ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.emojicopier.cancel().then(setState)}>
                  {t('ec.cancel')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!source || !target || source === target}
                  onClick={() => void window.emojicopier.copy({ sourceId: source, targetId: target, mode })}
                >
                  <Copy className="size-4" /> {t('ec.copy')}
                </button>
              )}
              {state.copying && <span className="text-[12px] text-accent">{t('ec.copying')}</span>}
            </div>
            {p && (
              <div className="space-y-1.5">
                <div className="h-2 overflow-hidden rounded-full bg-base/60">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="text-[12px] text-muted">
                  {t('ec.progress', { done: p.done, total: p.total, copied: p.copied, skipped: p.skipped, failed: p.failed })}
                </p>
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('ec.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.emojicopier.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('ec.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('ec.logEmpty')}</span>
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
