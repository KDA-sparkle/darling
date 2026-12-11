import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Camera, FolderOpen, Plus, Power, Trash2, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, ConsoleBox, EmptyState } from '../components/ui'
import type { PtState } from '@shared/profiletracker'

const EMPTY: PtState = {
  link: 'offline',
  tag: null,
  error: null,
  accountId: null,
  accounts: [],
  config: { targets: [] },
  changes: [],
  logs: []
}

const LINK_STYLE: Record<PtState['link'], string> = {
  offline: 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20',
  connecting: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  online: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  error: 'bg-rose-500/15 text-rose-300 ring-rose-400/25'
}

export function ProfileTrackerPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<PtState>(EMPTY)
  const [target, setTarget] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.profiletracker.getState().then(setState)
    return window.profiletracker.onEvent(setState)
  }, [])

  const online = state.link === 'online'
  const connecting = state.link === 'connecting'
  const cfg = state.config

  const addTarget = (): void => {
    if (target.trim()) {
      void window.profiletracker.addTarget(target.trim()).then(setState)
      setTarget('')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Camera className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.profiletracker.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ptk.subtitle')}</p>
        </div>
        <span className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1', LINK_STYLE[state.link])}>
          {t(`ptk.link.${state.link}`)}
          {state.tag ? ` · ${state.tag}` : ''}
        </span>
      </header>

      {state.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<Camera className="size-6" />} text={t('ptk.noAccounts')} />
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <SectionTitle title={t('ptk.connTitle')} hint={t('ptk.connHint')} />
            <label className="block space-y-1.5">
              <span className="block text-[12.5px] font-medium text-ink">{t('ptk.account')}</span>
              <select
                className="input"
                value={state.accountId ?? ''}
                disabled={online || connecting}
                onChange={(e) => void window.profiletracker.setAccount(e.target.value || null).then(setState)}
              >
                <option value="">{t('ptk.accountPlaceholder')}</option>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                    {a.username ? ` (${a.username})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-3">
              {online ? (
                <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.profiletracker.disconnect().then(setState)}>
                  <Power className="size-4" /> {t('ptk.disconnect')}
                </button>
              ) : (
                <button
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!state.accountId || connecting}
                  onClick={() => void window.profiletracker.connect().then(setState)}
                >
                  <Power className="size-4" /> {connecting ? t('ptk.connecting') : t('ptk.connect')}
                </button>
              )}
              <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.profiletracker.reveal()}>
                <FolderOpen className="size-4" /> {t('ptk.reveal')}
              </button>
              {state.error && <span className="text-[12px] text-rose-400">{state.error}</span>}
            </div>
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('ptk.targetsTitle')} hint={t('ptk.targetsHint')} />
            <div className="flex gap-2">
              <input
                className="input flex-1"
                placeholder="1234567890123456789"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTarget()}
              />
              <button className="btn-quiet inline-flex items-center gap-2" onClick={addTarget}>
                <Plus className="size-4" /> {t('ptk.addTarget')}
              </button>
            </div>
            {cfg.targets.length === 0 ? (
              <p className="text-[12px] text-faint">{t('ptk.targetsEmpty')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cfg.targets.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-lg bg-base/60 px-2.5 py-1 text-[12px] ring-1 ring-line/10">
                    <span className="font-mono">{id}</span>
                    <button className="text-faint hover:text-rose-400" onClick={() => void window.profiletracker.removeTarget(id).then(setState)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <SectionTitle title={t('ptk.changesTitle')} />
            {state.changes.length === 0 ? (
              <p className="text-[12px] text-faint">{t('ptk.changesEmpty')}</p>
            ) : (
              <div className="space-y-2">
                {state.changes.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1 ring-line/10">
                    <div className="flex items-center gap-2">
                      {c.oldUrl ? <img src={c.oldUrl} className="size-10 rounded-full" /> : <div className="size-10 rounded-full bg-raised" />}
                      <span className="text-faint">→</span>
                      {c.newUrl ? <img src={c.newUrl} className="size-10 rounded-full" /> : <div className="size-10 rounded-full bg-raised" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{c.userName}</div>
                      <div className="font-mono text-[11px] text-faint">{c.userId}</div>
                    </div>
                    <span className="shrink-0 text-[11px] text-faint">{new Date(c.at).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <ConsoleBox
            title={t('ptk.log')}
            scrollRef={logRef}
            actions={
              <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.profiletracker.clearLog().then(setState)}>
                <Trash2 className="size-3" /> {t('ptk.clear')}
              </button>
            }
          >
            {state.logs.length === 0 ? (
              <span className="text-faint">{t('ptk.logEmpty')}</span>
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
