import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Gauge, Trash2, Play, Square, Download, Upload } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, ConsoleBox } from '../components/ui'
import type { SpdState } from '@shared/speedtest'

const EMPTY: SpdState = { testing: false, phase: 'idle', result: null, logs: [] }

const PHASE_KEY: Record<SpdState['phase'], string> = {
  idle: 'spd.phase.idle',
  ping: 'spd.phase.ping',
  download: 'spd.phase.download',
  upload: 'spd.phase.upload',
  done: 'spd.phase.done'
}

export function SpeedtestPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<SpdState>(EMPTY)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.speedtest.getState().then(setState)
    return window.speedtest.onEvent(setState)
  }, [])

  const r = state.result

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Gauge className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold text-ink">{t('mod.speedtest.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('spd.subtitle')}</p>
        </div>
        {state.testing && (
          <span className="rounded-full bg-amber-500/15 px-3 py-1 text-[12px] font-medium text-amber-300 ring-1 ring-amber-400/25">
            {t(PHASE_KEY[state.phase])}
          </span>
        )}
      </header>

      <Card className="space-y-4">
        <SectionTitle title={t('spd.runTitle')} hint={t('spd.runHint')} />
        <div className="flex items-center gap-3">
          {state.testing ? (
            <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.speedtest.cancel().then(setState)}>
              <Square className="size-4" /> {t('spd.cancel')}
            </button>
          ) : (
            <button className="btn-primary inline-flex items-center gap-2" onClick={() => void window.speedtest.run()}>
              <Play className="size-4" /> {t('spd.run')}
            </button>
          )}
        </div>

        {r && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label={t('spd.ping')} value={r.pingMs != null ? `${r.pingMs}` : '—'} unit="ms" />
            <Metric label={t('spd.jitter')} value={r.jitterMs != null ? `${r.jitterMs}` : '—'} unit="ms" />
            <Metric label={t('spd.download')} value={r.downMbps != null ? `${r.downMbps}` : '—'} unit="Mbps" icon={<Download className="size-3.5" />} accent="emerald" />
            <Metric label={t('spd.upload')} value={r.upMbps != null ? `${r.upMbps}` : '—'} unit="Mbps" icon={<Upload className="size-3.5" />} accent="sky" />
          </div>
        )}
        {r?.server && <p className="text-[12px] text-faint">{t('spd.server')} : {r.server}</p>}
      </Card>

      <ConsoleBox
        title={t('spd.log')}
        scrollRef={logRef}
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.speedtest.clearLog().then(setState)}>
            <Trash2 className="size-3" /> {t('spd.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('spd.logEmpty')}</span>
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

function Metric({
  label,
  value,
  unit,
  icon,
  accent
}: {
  label: string
  value: string
  unit: string
  icon?: ReactNode
  accent?: 'emerald' | 'sky'
}): ReactNode {
  const color = accent === 'emerald' ? 'text-emerald-300' : accent === 'sky' ? 'text-sky-300' : 'text-ink'
  return (
    <div className="rounded-lg bg-base/50 px-3 py-3 ring-1 ring-line/10">
      <div className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-faint">
        {icon}
        {label}
      </div>
      <div className={cx('mt-1 text-[22px] font-bold', color)}>
        {value}
        <span className="ml-1 text-[12px] font-normal text-muted">{unit}</span>
      </div>
    </div>
  )
}
