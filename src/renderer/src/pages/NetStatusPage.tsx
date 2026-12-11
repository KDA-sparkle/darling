import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Activity, Trash2, Wifi } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, ConsoleBox } from '../components/ui'
import type { NsState } from '@shared/netstatus'

const EMPTY: NsState = { pinging: false, result: null, logs: [] }

export function NetStatusPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<NsState>(EMPTY)
  const [target, setTarget] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.netstatus.getState().then(setState)
    return window.netstatus.onEvent(setState)
  }, [])

  const r = state.result
  const go = (): void => {
    if (target.trim()) void window.netstatus.ping(target.trim())
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Activity className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.netstatus.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('ns.subtitle')}</p>
        </div>
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('ns.pingTitle')} hint={t('ns.pingHint')} />
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Field label={t('ns.target')}>
            <input
              className="input"
              placeholder="google.com / 1.1.1.1"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go()}
            />
          </Field>
          <div className="flex items-end">
            <button className="btn-primary inline-flex items-center gap-2" disabled={!target.trim() || state.pinging} onClick={go}>
              <Wifi className="size-4" /> {state.pinging ? t('ns.pinging') : t('ns.ping')}
            </button>
          </div>
        </div>

        {r && (
          <div className={cx('rounded-lg border p-4', r.alive ? 'border-emerald-400/30 bg-emerald-500/5' : 'border-rose-400/30 bg-rose-500/5')}>
            <div className="flex items-center gap-2">
              <span className={cx('size-2.5 rounded-full', r.alive ? 'bg-emerald-400' : 'bg-rose-400')} />
              <span className="text-[14px] font-semibold text-ink">{r.target}</span>
              <span className={cx('text-[12.5px]', r.alive ? 'text-emerald-300' : 'text-rose-300')}>
                {r.alive ? t('ns.alive') : t('ns.dead')}
                {r.avgMs != null ? ` · ${r.avgMs} ms` : ''}
              </span>
            </div>
            <pre className="mt-3 max-h-48 overflow-auto rounded bg-black/30 p-3 font-mono text-[11px] leading-relaxed text-muted">{r.output}</pre>
          </div>
        )}
      </Card>

      <ConsoleBox
        title={t('ns.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.netstatus.clearLog().then(setState)}>
            <Trash2 className="size-3" /> {t('ns.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('ns.logEmpty')}</span>
        ) : (
          state.logs.map((l, i) => (
            <div key={i} className={cx(l.level === 'error' && 'text-rose-400', l.level === 'warn' && 'text-amber-400', l.level === 'love' && 'text-accent')}>
              <span className="text-faint">{new Date(l.at).toLocaleTimeString()} </span>
              {l.text}
            </div>
          ))
        )}
      </ConsoleBox>
    </div>
  )
}
