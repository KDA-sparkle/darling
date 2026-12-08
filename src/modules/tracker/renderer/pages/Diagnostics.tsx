import { useCallback, useEffect, useState } from 'react'
import { isTKey } from '@tracker-shared/i18n'
import type { DiagnosticStatus, DiagnosticsReport } from '@tracker-shared/ipc'
import { Icon } from '../components/Icons'
import { PageHeader, Panel, cx } from '../components/ui'
import { useApp } from '../lib/store'

const TONE: Record<DiagnosticStatus, string> = {
  passed: 'border-ok/35 bg-ok/10 text-ok',
  warning: 'border-warn/35 bg-warn/10 text-warn',
  failed: 'border-danger/40 bg-danger/10 text-danger',
  unsupported: 'border-line/15 text-muted',
  unknown: 'border-dashed border-line/20 text-muted',
  'not-tested': 'border-dashed border-line/20 text-faint'
}

const ICON: Record<DiagnosticStatus, (typeof Icon)[keyof typeof Icon]> = {
  passed: Icon.Check,
  warning: Icon.Alert,
  failed: Icon.X,
  unsupported: Icon.Lock,
  unknown: Icon.Info,
  'not-tested': Icon.Clock
}

export function Diagnostics() {
  const { t, call, toast, meta, locale } = useApp()
  const [report, setReport] = useState<DiagnosticsReport | null>(null)
  const [running, setRunning] = useState(false)

  const run = useCallback(async () => {
    setRunning(true)
    const r = await call('diagnostics:run')
    if (r) setReport(r)
    setRunning(false)
  }, [call])

  useEffect(() => {
    void run()
  }, [run])

  const counts = report?.checks.reduce<Partial<Record<DiagnosticStatus, number>>>((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), {})

  return (
    <>
      <PageHeader
        title={t('nav.diagnostics')}
        subtitle={t('diag.subtitle')}
        actions={
          <>
            <button className="btn-ghost" onClick={run} disabled={running}>
              <Icon.Refresh size={15} className={running ? 'animate-spin' : undefined} />
              {t('diag.run')}
            </button>
            <button
              className="btn-primary"
              onClick={async () => {
                const r = await call('diagnostics:export')
                if (r?.ok) toast('ok', t('diag.exported'))
              }}
            >
              <Icon.Download size={15} />
              {t('diag.export')}
            </button>
          </>
        }
      />

      {meta.storageWarning && (
        <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.07] px-4 py-3 text-[12.5px]">
          <Icon.Alert size={16} className="mt-0.5 text-warn" />
          {meta.storageWarning}
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        {(Object.keys(TONE) as DiagnosticStatus[]).map((s) => (
          <span key={s} className={cx('chip !px-2.5 !py-1', TONE[s])}>
            {t(`diag.status.${s}`)} · {counts?.[s] ?? 0}
          </span>
        ))}
      </div>

      <Panel>
        {!report ? (
          <p className="text-faint">…</p>
        ) : (
          <ul className="divide-y divide-line/[0.05]">
            {report.checks.map((c) => {
              const I = ICON[c.status]
              return (
                <li key={c.id} className="grid grid-cols-[28px_220px_1fr_auto] items-center gap-4 py-3 max-[900px]:grid-cols-[28px_1fr_auto]">
                  <span className={cx('grid h-7 w-7 place-items-center rounded-lg border', TONE[c.status])}>
                    <I size={14} />
                  </span>
                  <span className="font-medium">{isTKey(c.label) ? t(c.label) : c.label}</span>
                  <span className="text-[12.5px] text-muted max-[900px]:col-span-3 max-[900px]:col-start-2 max-[900px]:row-start-2">{c.detail}</span>
                  <span className={cx('chip', TONE[c.status])}>{t(`diag.status.${c.status}`)}</span>
                </li>
              )
            })}
          </ul>
        )}
        {report && (
          <p className="mt-4 text-[11.5px] text-faint">
            {t('diag.generated', { v: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(report.generatedAt)) })} · v{meta.version} · {meta.timeZone}
          </p>
        )}
      </Panel>
      <p className="mt-4 text-[12px] text-faint">{t('diag.exportNote')}</p>
    </>
  )
}
