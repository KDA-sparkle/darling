import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Archive as ArchiveIcon, FolderOpen, Hash, Search } from 'lucide-react'
import { useApp } from '../lib/store'
import { Card, Field, PageHeader, SectionTitle } from '../components/ui'
import type { MaMessage, MaResult, MaSummary } from '@shared/archive'

const PAGE = 200

function fmtDate(ts: number): string {
  if (!ts) return '-'
  return new Date(ts).toLocaleString()
}

function Stat({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="panel flex flex-col gap-0.5 px-3.5 py-2.5">
      <span className="text-[15px] font-semibold tabular-nums text-ink">{value}</span>
      <span className="text-[10.5px] uppercase tracking-wide text-faint">{label}</span>
    </div>
  )
}

export function Archive(): ReactNode {
  const { t } = useApp()
  const [folder, setFolder] = useState('')
  const [indexing, setIndexing] = useState(false)
  const [summary, setSummary] = useState<MaSummary | null>(null)

  const [query, setQuery] = useState('')
  const [channelId, setChannelId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const [result, setResult] = useState<MaResult | null>(null)
  const [rows, setRows] = useState<MaMessage[]>([])
  const [offset, setOffset] = useState(0)
  const [searching, setSearching] = useState(false)

  useEffect(() => () => void window.archive.clear(), [])

  const pick = async (): Promise<void> => {
    const f = await window.archive.pickFolder()
    if (f) setFolder(f)
  }
  const doIndex = async (): Promise<void> => {
    if (!folder) return
    setIndexing(true)
    setResult(null)
    setRows([])
    try {
      const s = await window.archive.index(folder)
      setSummary(s)
    } finally {
      setIndexing(false)
    }
  }

  const runSearch = useCallback(
    async (nextOffset: number): Promise<void> => {
      if (!summary) return
      setSearching(true)
      try {
        const r = await window.archive.search({
          query,
          channelId,
          from,
          to,
          limit: PAGE,
          offset: nextOffset
        })
        setResult(r)
        setRows((prev) => (nextOffset === 0 ? r.matches : [...prev, ...r.matches]))
        setOffset(nextOffset)
      } finally {
        setSearching(false)
      }
    },
    [summary, query, channelId, from, to]
  )

  // Re-run from the top whenever a filter changes (debounced).
  useEffect(() => {
    if (!summary) return
    const h = setTimeout(() => void runSearch(0), 250)
    return () => clearTimeout(h)
  }, [summary, query, channelId, from, to, runSearch])

  return (
    <div className="space-y-6">
      <PageHeader icon={<ArchiveIcon className="size-6" />} title={t('mod.archive.name')} subtitle={t('mod.archive.desc')} />

      <div className="panel flex items-start gap-3 p-4">
        <ArchiveIcon className="mt-0.5 size-5 shrink-0 text-accent" />
        <p className="text-[12.5px] leading-relaxed text-muted">{t('ma.help')}</p>
      </div>

      <Card className="space-y-3">
        <SectionTitle title={t('ma.source')} />
        <div className="flex flex-wrap items-center gap-2">
          <input className="input min-w-[220px] flex-1" value={folder} readOnly placeholder={t('ma.folderPlaceholder')} />
          <button className="btn-quiet" onClick={pick}>
            <FolderOpen className="size-4" /> {t('ma.browse')}
          </button>
          <button className="btn-primary" disabled={!folder || indexing} onClick={doIndex}>
            {indexing ? t('ma.indexing') : t('ma.index')}
          </button>
        </div>
      </Card>

      {summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t('ma.stat.messages')} value={summary.total.toLocaleString()} />
            <Stat label={t('ma.stat.channels')} value={String(summary.channels.length)} />
            <Stat label={t('ma.stat.oldest')} value={summary.oldest ? new Date(summary.oldest).toLocaleDateString() : '-'} />
            <Stat label={t('ma.stat.newest')} value={summary.newest ? new Date(summary.newest).toLocaleDateString() : '-'} />
          </div>

          <Card className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('ma.query')}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                  <input className="input !pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ma.queryPlaceholder')} />
                </div>
              </Field>
              <Field label={t('ma.channel')}>
                <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                  <option value="">{t('ma.allChannels')}</option>
                  {summary.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.guild} ({c.count})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('ma.from')}>
                <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label={t('ma.to')}>
                <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
          </Card>

          {result && (
            <div className="flex items-center justify-between px-1 text-[12px] text-faint">
              <span>{t('ma.resultCount', { n: result.total, ms: result.tookMs })}</span>
            </div>
          )}

          <div className="space-y-2">
            {rows.length === 0 ? (
              <Card>
                <p className="py-10 text-center text-[13px] text-faint">{searching ? t('ma.searching') : t('ma.noResult')}</p>
              </Card>
            ) : (
              rows.map((m, i) => (
                <div key={i} className="panel p-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-faint">
                    <span className="inline-flex items-center gap-1 text-muted">
                      <Hash className="size-3" />
                      {m.channel}
                    </span>
                    <span>· {m.guild}</span>
                    <span className="ml-auto">{fmtDate(m.ts)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">{m.content}</p>
                </div>
              ))
            )}
            {result && rows.length < result.total && (
              <button className="btn-quiet mx-auto mt-1 flex" disabled={searching} onClick={() => runSearch(offset + PAGE)}>
                {t('ma.loadMore')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
