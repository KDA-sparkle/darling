import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Gamepad2, Play, RefreshCw, Search, Square, Star, Timer } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, EmptyState, PageHeader, SectionTitle } from '../components/ui'
import type { FakeGamesState, GameEntry } from '@shared/fakegames'

function useTick(active: boolean): number {
  const [, setN] = useState(0)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setN((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [active])
  return Date.now()
}

function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`
}

function GameIcon({ url }: { url?: string | null }): ReactNode {
  const [broken, setBroken] = useState(false)
  return (
    <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-accent/15 text-accent">
      {url && !broken ? (
        <img src={url} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <Gamepad2 className="size-4" />
      )}
    </div>
  )
}

function GameRow({
  g,
  running,
  fav,
  onLaunch,
  onFav,
  onQuest
}: {
  g: GameEntry
  running: boolean
  fav: boolean
  onLaunch: () => void
  onFav: () => void
  onQuest?: () => void
}): ReactNode {
  const { t } = useApp()
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line/[0.08] bg-raised/40 px-3.5 py-2.5">
      <GameIcon url={g.iconUrl} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-ink">{g.name}</div>
        <div className="truncate font-mono text-[11px] text-faint">{g.exePath}</div>
      </div>
      <button
        onClick={onFav}
        title={t('fg.fav')}
        className={cx('btn-ghost !px-2 !py-1.5', fav ? 'text-warn' : 'text-faint')}
      >
        <Star className="size-4" fill={fav ? 'currentColor' : 'none'} />
      </button>
      {onQuest && (
        <button className="btn-ghost !px-2 !py-1.5 text-accent" title={t('fg.questQuick')} onClick={onQuest}>
          <Timer className="size-4" />
        </button>
      )}
      <button className="btn-primary !py-1.5" disabled={running} onClick={onLaunch}>
        <Play className="size-3.5" /> {running ? '…' : t('fg.launch')}
      </button>
    </div>
  )
}

export function FakeGames(): ReactNode {
  const { t } = useApp()
  const [state, setState] = useState<FakeGamesState | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GameEntry[]>([])
  const [questId, setQuestId] = useState('')
  const [questMin, setQuestMin] = useState(15)
  const searchSeq = useRef(0)
  // Tick only while a game runs: it only feeds the elapsed / quest countdown.
  const now = useTick(!!state?.running.length)

  useEffect(() => {
    window.fakegames.getState().then(setState)
    return window.fakegames.onChanged(setState)
  }, [])

  // debounced search
  useEffect(() => {
    const seq = ++searchSeq.current
    const handle = setTimeout(() => {
      window.fakegames.search(query).then((r) => {
        if (seq === searchSeq.current) setResults(r)
      })
    }, 160)
    return () => clearTimeout(handle)
  }, [query, state?.catalog.count])

  const runningByPath = useMemo(() => new Set((state?.running ?? []).map((r) => r.exePath)), [state])
  const favSet = useMemo(() => new Set(state?.favorites ?? []), [state])

  if (!state)
    return (
      <div className="flex items-center justify-center py-20">
        <span className="size-7 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
      </div>
    )

  const c = state.catalog
  const catalogLabel = c.loading
    ? t('fg.loading')
    : c.error && c.source !== 'cache'
      ? t('fg.offline')
      : t('fg.count', { n: c.count })

  const favGames = state.favoriteGames
  // Quest picker lists favorites first (recurring quests), then search results.
  const questOptions = [...favGames, ...results.filter((g) => !favSet.has(g.id))].slice(0, 60)

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Gamepad2 className="size-6" />}
        title={t('mod.fakegames.name')}
        subtitle={t('fg.playing')}
        actions={
          <button className="btn-quiet" onClick={() => window.fakegames.refresh()} disabled={c.loading}>
            <RefreshCw className={cx('size-4', c.loading && 'animate-spin')} /> {t('fg.refresh')}
          </button>
        }
      />

      {!state.stubAvailable && (
        <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-[12.5px] text-danger">{t('fg.nostub')}</div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* favorites + catalogue + search */}
        <div className="space-y-6">
          {favGames.length > 0 && (
            <Card>
              <SectionTitle title={t('fg.favorites', { n: favGames.length })} hint={t('fg.favoritesHint')} />
              <div className="mt-3 space-y-1.5">
                {favGames.map((g) => (
                  <GameRow
                    key={g.id}
                    g={g}
                    running={runningByPath.has(g.exePath)}
                    fav
                    onLaunch={() => window.fakegames.launch(g.id)}
                    onFav={() => window.fakegames.toggleFav(g.id)}
                    onQuest={() => window.fakegames.startQuest(g.id, questMin)}
                  />
                ))}
              </div>
            </Card>
          )}
          <Card className="flex flex-col">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input className="input pl-9" placeholder={t('fg.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="mb-2 text-[11.5px] text-muted">{catalogLabel}</div>
          <div className="max-h-[56vh] space-y-1.5 overflow-y-auto pr-1">
            {results.length === 0 && !c.loading && (
              <EmptyState icon={<Search className="size-7" />} text={t('fg.emptyCatalog')} />
            )}
            {results.map((g) => (
              <GameRow
                key={g.id}
                g={g}
                running={runningByPath.has(g.exePath)}
                fav={favSet.has(g.id)}
                onLaunch={() => window.fakegames.launch(g.id)}
                onFav={() => window.fakegames.toggleFav(g.id)}
              />
            ))}
          </div>
        </Card>
        </div>

        {/* running + quest */}
        <div className="space-y-6">
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <SectionTitle title={t('fg.running', { n: state.running.length })} />
              {state.running.length > 0 && (
                <button className="btn-ghost !py-1 text-danger" onClick={() => window.fakegames.stopAll()}>
                  {t('fg.stopAll')}
                </button>
              )}
            </div>
            {state.running.length === 0 ? (
              <p className="py-2 text-[13px] text-muted">{t('fg.none')}</p>
            ) : (
              <div className="space-y-1.5">
                {state.running.map((r) => {
                  const left = r.questEndsAt ? Math.max(0, Math.ceil((r.questEndsAt - now) / 60000)) : null
                  return (
                    <div key={r.exePath} className="flex items-center gap-3 rounded-lg border border-line/[0.08] bg-raised/40 px-3.5 py-2.5">
                      <GameIcon url={r.iconUrl} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-ink">{r.name}</div>
                        <div className="font-mono text-[11px] text-faint">
                          {elapsed(now - r.startedAt)}
                          {left !== null && <span className="text-accent"> · {t('fg.questLeft', { m: left })}</span>}
                        </div>
                      </div>
                      <button className="btn-ghost !px-2 !py-1.5 text-danger" title={t('fg.stop')} onClick={() => window.fakegames.stop(r.exePath)}>
                        <Square className="size-4" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          <Card>
            <SectionTitle title={t('fg.quest')} hint={t('fg.questHint')} />
            <select className="input mb-2" value={questId} onChange={(e) => setQuestId(e.target.value)}>
              <option value="">-</option>
              {questOptions.map((g) => (
                <option key={g.id} value={g.id}>
                  {favSet.has(g.id) ? '★ ' : ''}
                  {g.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={600}
                className="input !w-24"
                value={questMin}
                onChange={(e) => setQuestMin(Number(e.target.value))}
              />
              <span className="text-[12px] text-muted">{t('fg.minutes')}</span>
              <button
                className="btn-primary ml-auto"
                disabled={!questId}
                onClick={() => questId && window.fakegames.startQuest(questId, questMin)}
              >
                <Timer className="size-4" /> {t('fg.start')}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
