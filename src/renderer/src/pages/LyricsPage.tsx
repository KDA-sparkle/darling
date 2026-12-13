import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Music, Play, RotateCcw, Search, Square, Trash2 } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, SectionTitle, Field, Row, Toggle, ConsoleBox, EmptyState, PageHeader } from '../components/ui'
import { LY_DEFAULT_CONFIG, type LyState } from '@shared/lyrics'

const EMPTY: LyState = {
  config: { ...LY_DEFAULT_CONFIG },
  searching: false,
  results: [],
  error: null,
  playback: { track: null, running: false, positionMs: 0, lengthMs: 0, lines: [], lineIndex: -1 },
  logs: []
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function LyricsPage(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<LyState>(EMPTY)
  const [query, setQuery] = useState('')
  const lineRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.lyrics.getState().then(setState)
    return window.lyrics.onEvent(setState)
  }, [])

  const pb = state.playback
  const c = state.config

  // Keep the current line centered inside the lyrics box (only that box scrolls).
  useEffect(() => {
    const box = boxRef.current
    const line = lineRef.current
    if (!box || !line) return
    box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2, behavior: 'smooth' })
  }, [pb.lineIndex])

  const search = (): void => {
    void window.lyrics.search(query).then(setState)
  }

  const synced = pb.lines.length > 0 && pb.lines[0].t !== null
  const pct = pb.lengthMs ? Math.min(100, (pb.positionMs / pb.lengthMs) * 100) : 0

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader icon={<Music className="size-6" />} title={t('mod.lyrics.name')} subtitle={t('mod.lyrics.subtitle')} />

      <Card className="space-y-4">
        <SectionTitle title={t('mod.lyrics.searchTitle')} hint={t('mod.lyrics.searchHint')} />
        <div className="flex gap-2">
          <input
            className="input flex-1"
            value={query}
            placeholder={t('mod.lyrics.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') search()
            }}
          />
          <button className="btn-primary inline-flex items-center gap-2" disabled={state.searching} onClick={search}>
            <Search className="size-4" />
            {state.searching ? t('mod.lyrics.searching') : t('mod.lyrics.search')}
          </button>
        </div>
        {state.error && <p className="text-[12.5px] text-rose-300">{t(state.error)}</p>}
        {state.results.length > 0 && (
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {state.results.map((r) => {
              const usable = r.synced || r.plain
              const current = pb.track?.id === r.id
              return (
                <div key={r.id} className={cx('flex items-center gap-3 rounded-lg bg-base/40 px-3 py-2 ring-1', current ? 'ring-accent/40' : 'ring-line/10')}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-ink">{r.name}</div>
                    <div className="truncate text-[11.5px] text-muted">
                      {r.artist}
                      {r.album ? ` · ${r.album}` : ''}
                      {r.duration ? ` · ${clock(r.duration * 1000)}` : ''}
                    </div>
                  </div>
                  <span
                    className={cx(
                      'shrink-0 rounded-full px-2 py-0.5 text-[10.5px] ring-1',
                      r.synced ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/20' : usable ? 'bg-amber-500/10 text-amber-300 ring-amber-400/20' : 'bg-zinc-500/10 text-zinc-400 ring-zinc-400/20'
                    )}
                  >
                    {r.synced ? t('mod.lyrics.synced') : usable ? t('mod.lyrics.plain') : r.instrumental ? t('mod.lyrics.instrumental') : t('mod.lyrics.none')}
                  </span>
                  <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[12px]" disabled={!usable} onClick={() => void window.lyrics.start(r.id).then(setState)}>
                    <Play className="size-3.5" /> {t('mod.lyrics.start')}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <SectionTitle title={t('mod.lyrics.nowTitle')} hint={t('mod.lyrics.nowHint')} />
        {!pb.track ? (
          <EmptyState icon={<Music className="size-6" />} text={t('mod.lyrics.nothing')} />
        ) : (
          <>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-semibold text-ink">{pb.track.name}</div>
                <div className="truncate text-[12px] text-muted">
                  {pb.track.artist}
                  {synced ? '' : ` · ${t('mod.lyrics.plain')}`}
                </div>
              </div>
              {pb.running ? (
                <>
                  <button className="btn-quiet inline-flex items-center gap-2" onClick={() => void window.lyrics.restart().then(setState)}>
                    <RotateCcw className="size-4" /> {t('mod.lyrics.restart')}
                  </button>
                  <button className="btn-quiet inline-flex items-center gap-2 hover:!text-danger" onClick={() => void window.lyrics.stop().then(setState)}>
                    <Square className="size-4" /> {t('mod.lyrics.stop')}
                  </button>
                </>
              ) : (
                <button className="btn-primary inline-flex items-center gap-2" onClick={() => void window.lyrics.restart().then(setState)}>
                  <Play className="size-4" /> {t('mod.lyrics.resume')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 text-[11px] text-faint">
              <span className="w-10 text-right tabular-nums">{clock(pb.positionMs)}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/10">
                <div className="h-full rounded-full bg-accent/70 transition-[width] duration-300" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-10 tabular-nums">{clock(pb.lengthMs)}</span>
            </div>
            <div ref={boxRef} className="relative h-64 overflow-y-auto rounded-lg border border-line/[0.06] bg-black/30 px-4 py-3">
              {pb.lines.map((l, i) => (
                <div
                  key={i}
                  ref={i === pb.lineIndex ? lineRef : undefined}
                  className={cx(
                    'py-0.5 text-[13px] transition-colors',
                    i === pb.lineIndex && pb.running ? 'font-semibold text-accent' : i < pb.lineIndex ? 'text-muted' : 'text-faint'
                  )}
                >
                  {l.text || '♪'}
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Card>
        <SectionTitle title={t('mod.lyrics.settingsTitle')} />
        <Row label={t('mod.lyrics.loop')} hint={t('mod.lyrics.loopHint')}>
          <Toggle on={c.loop} onChange={(loop) => void window.lyrics.setConfig({ loop }).then(setState)} />
        </Row>
        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          <Field label={t('mod.lyrics.offset')} hint={t('mod.lyrics.offsetHint')}>
            <div className="flex items-center gap-2">
              <button className="btn-quiet !px-2.5" onClick={() => void window.lyrics.setConfig({ offsetMs: c.offsetMs - 500 }).then(setState)}>
                -0.5s
              </button>
              <span className="w-16 text-center text-[13px] tabular-nums text-ink">{(c.offsetMs / 1000).toFixed(1)}s</span>
              <button className="btn-quiet !px-2.5" onClick={() => void window.lyrics.setConfig({ offsetMs: c.offsetMs + 500 }).then(setState)}>
                +0.5s
              </button>
            </div>
          </Field>
          <Field label={t('mod.lyrics.plainInterval')} hint={t('mod.lyrics.plainIntervalHint')}>
            <input
              type="number"
              min={3}
              max={120}
              className="input"
              value={c.plainIntervalSec}
              onChange={(e) => void window.lyrics.setConfig({ plainIntervalSec: Number(e.target.value) }).then(setState)}
            />
          </Field>
        </div>
      </Card>

      <ConsoleBox
        title={t('mod.lyrics.log')}
        heightClass="h-36"
        actions={
          <button className="btn-ghost inline-flex items-center gap-1 !px-2 !py-1 text-[11px]" onClick={() => void window.lyrics.clearLog().then(setState)}>
            <Trash2 className="size-3" /> {t('mod.lyrics.clear')}
          </button>
        }
      >
        {state.logs.length === 0 ? (
          <span className="text-faint">{t('mod.lyrics.logEmpty')}</span>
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
