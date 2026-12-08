import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Database, FolderOpen, Search, Square } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, EmptyState, Field, PageHeader } from '../components/ui'
import type { DsMatch, DsResult } from '@shared/dbsearch'

export function DbSearch(): ReactNode {
  const { t } = useApp()
  const [folder, setFolder] = useState('')
  const [term, setTerm] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ scanned: number; matches: number; current: string } | null>(null)
  const [result, setResult] = useState<DsResult | null>(null)
  const termRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => window.dbsearch.onProgress(setProgress), [])

  const pick = async (): Promise<void> => {
    const f = await window.dbsearch.pickFolder()
    if (f) setFolder(f)
  }

  const run = async (): Promise<void> => {
    if (!folder || !term.trim()) return
    setBusy(true)
    setResult(null)
    setProgress({ scanned: 0, matches: 0, current: '' })
    try {
      const r = await window.dbsearch.search({ folder, term, caseSensitive, wholeWord })
      setResult(r)
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  // Group matches by file for display.
  const grouped = useMemo(() => {
    if (!result) return []
    const map = new Map<string, DsMatch[]>()
    for (const m of result.matches) {
      const arr = map.get(m.file)
      if (arr) arr.push(m)
      else map.set(m.file, [m])
    }
    return [...map.entries()]
  }, [result])

  return (
    <div className="space-y-6">
      <PageHeader icon={<Database className="size-6" />} title={t('mod.dbsearch.name')} subtitle={t('mod.dbsearch.desc')} />

      <Card className="space-y-4">
        <Field label={t('ds.folder')}>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="C:\\…"
            />
            <button className="btn-quiet shrink-0" onClick={pick}>
              <FolderOpen className="size-4" /> {t('ds.pick')}
            </button>
          </div>
        </Field>

        <Field label={t('ds.term')}>
          <input
            ref={termRef}
            className="input"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !busy && run()}
            placeholder={t('ds.termPlaceholder')}
          />
        </Field>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> {t('ds.case')}
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /> {t('ds.word')}
          </label>
          <div className="ml-auto flex gap-2">
            {busy && (
              <button className="btn-quiet text-danger" onClick={() => window.dbsearch.cancel()}>
                <Square className="size-4" /> {t('ds.cancel')}
              </button>
            )}
            <button className="btn-primary" disabled={busy || !folder || !term.trim()} onClick={run}>
              <Search className="size-4" /> {t('ds.search')}
            </button>
          </div>
        </div>

        {busy && progress && (
          <div className="rounded-lg border border-line/[0.06] bg-black/20 px-3 py-2 text-[11.5px] text-muted">
            {t('ds.scanned', { n: progress.scanned, m: progress.matches })}
            {progress.current && <div className="truncate text-faint">{progress.current}</div>}
          </div>
        )}
      </Card>

      {result && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="font-semibold text-ink">
              {t('ds.resultsHead', { files: grouped.length, matches: result.matches.length })}
            </span>
            <span className="text-faint">
              {t('ds.took', { files: result.filesScanned, ms: result.tookMs })}
              {result.truncated && ` · ${t('ds.truncated')}`}
              {result.cancelled && ` · ${t('ds.cancelled')}`}
            </span>
          </div>

          {result.matches.length === 0 ? (
            <EmptyState icon={<Search className="size-7" />} text={t('ds.none')} />
          ) : (
            <div className="max-h-[58vh] space-y-3 overflow-y-auto pr-1">
              {grouped.map(([file, ms]) => (
                <div key={file}>
                  <div className="mb-1 truncate font-mono text-[11.5px] font-semibold text-accent">{file}</div>
                  <div className="space-y-0.5 border-l border-line/10 pl-3">
                    {ms.map((m, i) => (
                      <div key={i} className="flex gap-2 font-mono text-[11.5px]">
                        <span className="shrink-0 text-faint">{m.line}</span>
                        <span className="min-w-0 flex-1 truncate text-muted">{m.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
