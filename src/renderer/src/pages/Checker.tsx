import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AtSign, Ban, Check, Download, Play, Square, Trash2, TriangleAlert } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, ConsoleBox, Field, PageHeader, SectionTitle, Toggle } from '../components/ui'
import type { CkMode, CkState, CkStatus } from '@shared/checker'

const STATUS_STYLE: Record<CkStatus, string> = {
  dispo: 'text-ok',
  pris: 'text-faint',
  invalide: 'text-warn',
  erreur: 'text-danger'
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }): ReactNode {
  return (
    <div className="panel flex flex-col items-center gap-0.5 px-3 py-2.5">
      <span className={cx('text-lg font-semibold tabular-nums', tone ?? 'text-ink')}>{value}</span>
      <span className="text-[10.5px] uppercase tracking-wide text-faint">{label}</span>
    </div>
  )
}

export function Checker(): ReactNode {
  const { t } = useApp()
  const [s, setS] = useState<CkState | null>(null)
  const [mode, setMode] = useState<CkMode>('random')
  const [length, setLength] = useState(4)
  const [count, setCount] = useState(50)
  const [usernames, setUsernames] = useState('')
  const [delayMs, setDelayMs] = useState(500)
  const [useProxy, setUseProxy] = useState(false)
  const [proxyText, setProxyText] = useState('')
  const [exportMsg, setExportMsg] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    window.checker.getState().then(setS)
    const off = window.checker.onEvent(setS)
    return off
  }, [])
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [s?.recent.length])

  if (!s) return null

  const start = (): void => {
    if (useProxy) void window.checker.setProxies(proxyText)
    void window.checker.start({ mode, length, count, usernames, delayMs, useProxy })
  }
  const doExport = async (): Promise<void> => {
    const r = await window.checker.exportAvailable()
    setExportMsg(r.ok ? t('ck.exported', { n: r.count ?? 0 }) : t('ck.exportNone'))
    setTimeout(() => setExportMsg(null), 4000)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<AtSign className="size-6" />}
        title={t('mod.checker.name')}
        subtitle={t('mod.checker.desc')}
      />

      <div className="panel flex items-start gap-3 border border-warn/30 p-4">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('ck.warn')}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('ck.stat.checked')} value={s.checked} />
        <Stat label={t('ck.stat.available')} value={s.availableCount} tone="text-ok" />
        <Stat label={t('ck.stat.taken')} value={s.takenCount} tone="text-faint" />
        <Stat label={t('ck.stat.errors')} value={s.errorCount} tone="text-danger" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="space-y-4">
          <SectionTitle title={t('ck.config')} />

          <div className="flex gap-2">
            {(['random', 'list'] as CkMode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={cx(
                  'flex-1 rounded-lg px-3 py-2 text-[12.5px] font-medium transition',
                  mode === m ? 'bg-accent/85 text-white' : 'bg-raised/60 text-muted hover:text-ink'
                )}
              >
                {t(`ck.mode.${m}`)}
              </button>
            ))}
          </div>

          {mode === 'random' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('ck.length')}>
                <input
                  type="number"
                  min={2}
                  max={32}
                  className="input"
                  value={length}
                  onChange={(e) => setLength(Number(e.target.value))}
                />
              </Field>
              <Field label={t('ck.count')}>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  className="input"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </Field>
            </div>
          ) : (
            <Field label={t('ck.list')} hint={t('ck.listHint')}>
              <textarea
                className="input min-h-[120px] resize-y font-mono text-[12px]"
                value={usernames}
                onChange={(e) => setUsernames(e.target.value)}
                placeholder={'luna\nnova\nkai'}
              />
            </Field>
          )}

          <Field label={t('ck.delay')} hint={t('ck.delayHint')}>
            <input
              type="number"
              min={0}
              className="input"
              value={delayMs}
              onChange={(e) => setDelayMs(Number(e.target.value))}
            />
          </Field>

          <div className="space-y-2 border-t border-line/[0.06] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] text-ink">{t('ck.useProxy')}</span>
              <Toggle on={useProxy} onChange={setUseProxy} />
            </div>
            {useProxy && (
              <Field label={t('ck.proxies')} hint={t('ck.proxiesHint')}>
                <textarea
                  className="input min-h-[72px] resize-y font-mono text-[11.5px]"
                  value={proxyText}
                  onChange={(e) => setProxyText(e.target.value)}
                  placeholder={'1.2.3.4:8080\n5.6.7.8:3128'}
                />
              </Field>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {s.running ? (
              <button className="btn-ghost" onClick={() => window.checker.stop()}>
                <Square className="size-4" /> {t('ck.stop')}
              </button>
            ) : (
              <button
                className="btn-primary"
                onClick={start}
                disabled={mode === 'list' && !usernames.trim()}
              >
                <Play className="size-4" /> {t('ck.start')}
              </button>
            )}
            <button className="btn-quiet" onClick={() => window.checker.clear()} disabled={s.running}>
              <Trash2 className="size-4" /> {t('ck.clear')}
            </button>
            <button
              className="btn-quiet ml-auto"
              onClick={doExport}
              disabled={s.availableCount === 0}
            >
              <Download className="size-4" /> {t('ck.export')}
            </button>
          </div>
          {exportMsg && <p className="text-[11.5px] text-muted">{exportMsg}</p>}
        </Card>

        <ConsoleBox title={t('ck.feed')} heightClass="h-[62vh]" scrollRef={logRef}>
          {s.recent.length === 0 ? (
            <div className="text-faint">{t('ck.empty')}</div>
          ) : (
            s.recent.map((h, i) => (
              <div key={i} className={cx('flex items-center gap-2', STATUS_STYLE[h.status])}>
                {h.status === 'dispo' ? (
                  <Check className="size-3.5" />
                ) : h.status === 'erreur' ? (
                  <Ban className="size-3.5" />
                ) : (
                  <span className="inline-block size-3.5" />
                )}
                <span className="font-mono">{h.username}</span>
                <span className="ml-auto text-[10.5px] uppercase opacity-70">
                  {t(`ck.status.${h.status}`)}
                </span>
              </div>
            ))
          )}
        </ConsoleBox>
      </div>
    </div>
  )
}
