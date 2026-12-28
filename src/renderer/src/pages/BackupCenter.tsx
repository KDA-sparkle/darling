import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Download, Upload, RefreshCw, ShieldAlert, CircleCheck, CircleX, FileArchive, Info } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle } from '../components/ui'
import type { BkInfo } from '@shared/backup'

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} Mo`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} Ko`
  return `${n} o`
}

export function BackupCenter(): ReactNode {
  const { t } = useApp()
  const [info, setInfo] = useState<BkInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [restart, setRestart] = useState(false)
  const [working, setWorking] = useState<'bk.exporting' | 'bk.importing' | null>(null)

  const refresh = async (): Promise<void> => {
    setInfo(await window.backup.info())
  }
  useEffect(() => {
    void refresh()
  }, [])

  const doExport = async (): Promise<void> => {
    setBusy(true)
    setWorking('bk.exporting')
    setMsg(null)
    setRestart(false)
    try {
      const r = await window.backup.exportBackup()
      if (r.cancelled) return
      const left = r.missing?.length
        ? ` ${t('bk.missing', { n: r.missing.length, files: r.missing.slice(0, 8).join(', ') + (r.missing.length > 8 ? '…' : '') })}`
        : ''
      setMsg(r.ok ? { ok: true, text: t('bk.exported', { n: r.count ?? 0 }) + left } : { ok: false, text: r.error ?? t('bk.failed') })
    } finally {
      setWorking(null)
      setBusy(false)
    }
  }

  const doImport = async (): Promise<void> => {
    setBusy(true)
    setWorking('bk.importing')
    setConfirm(false)
    setMsg(null)
    try {
      const r = await window.backup.importBackup()
      if (r.cancelled) return
      setMsg(r.ok ? { ok: true, text: t('bk.imported', { n: r.restored ?? 0 }) } : { ok: false, text: r.error ?? t('bk.failed') })
      if (r.ok) {
        setRestart(true)
        void refresh()
      }
    } finally {
      setWorking(null)
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink">{t('mod.backup.name')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('bk.subtitle')}</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-warn/25 bg-warn/[0.06] px-4 py-3 text-[12.5px] text-warn">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" />
        <span>{t('bk.warn')}</span>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Card>
          <SectionTitle title={t('bk.export')} hint={t('bk.exportHint')} />
          <div className="mb-4 flex items-center gap-2 text-[12.5px] text-muted">
            <FileArchive className="size-4 text-faint" />
            {info ? t('bk.summary', { n: info.fileCount, size: fmtBytes(info.totalBytes) }) : '…'}
          </div>
          <button className="btn-primary w-full" onClick={doExport} disabled={busy}>
            <Download className="size-4" /> {t('bk.exportBtn')}
          </button>
        </Card>

        <Card>
          <SectionTitle title={t('bk.import')} hint={t('bk.importHint')} />
          {confirm ? (
            <div className="space-y-3">
              <p className="text-[12.5px] text-danger">{t('bk.confirm')}</p>
              <div className="flex gap-2">
                <button className="btn-quiet flex-1" onClick={() => setConfirm(false)} disabled={busy}>
                  {t('bk.cancel')}
                </button>
                <button className="btn-primary flex-1 bg-danger/85 hover:bg-danger" onClick={doImport} disabled={busy}>
                  <Upload className="size-4" /> {t('bk.confirmBtn')}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn-primary w-full" onClick={() => setConfirm(true)} disabled={busy}>
              <Upload className="size-4" /> {t('bk.importBtn')}
            </button>
          )}
        </Card>
      </div>

      {working && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-info/25 bg-info/[0.06] px-3 py-2 text-[12px] text-info">
          <RefreshCw className="size-4 animate-spin" /> {t(working)}
        </div>
      )}
      {msg && (
        <div
          className={cx(
            'flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]',
            msg.ok ? 'border-ok/25 bg-ok/[0.07] text-ok' : 'border-danger/25 bg-danger/[0.07] text-danger'
          )}
        >
          {msg.ok ? <CircleCheck className="size-4" /> : <CircleX className="size-4" />}
          <span>{msg.text}</span>
        </div>
      )}
      {restart && (
        <div className="flex items-center gap-2 rounded-lg border border-info/25 bg-info/[0.06] px-3 py-2 text-[12px] text-info">
          <Info className="size-4" /> {t('bk.restartHint')}
        </div>
      )}

      {info && info.items.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <SectionTitle title={t('bk.whatIncluded')} />
            <button className="btn-quiet" onClick={refresh} disabled={busy}>
              <RefreshCw className="size-4" /> {t('bk.refresh')}
            </button>
          </div>
          <div className="max-h-[300px] space-y-0.5 overflow-y-auto pr-1">
            {info.items.map((it) => (
              <div key={it.path} className="flex items-center justify-between gap-3 rounded px-2 py-1 text-[11.5px] hover:bg-white/[0.03]">
                <span className="truncate font-mono text-muted">{it.path}</span>
                <span className="shrink-0 text-faint">{fmtBytes(it.bytes)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
