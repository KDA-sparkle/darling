import type { ReactNode } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { Crosshair, Search } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, EmptyState } from '../components/ui'
import { VL_CATEGORIES, type VlCategory, type VlItem } from '@shared/valorant'

export function ValorantPage(): ReactNode {
  const { t } = useApp()
  const [category, setCategory] = useState<VlCategory>('agents')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<VlItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    (cat: VlCategory, q: string): void => {
      setLoading(true)
      setError(null)
      void window.valorant.fetch(cat, q).then((r) => {
        setItems(r.items)
        setError(r.error)
        setLoading(false)
      })
    },
    []
  )

  useEffect(() => {
    run(category, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category])

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="glyph-tile size-14 shrink-0">
          <Crosshair className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="display text-[22px] font-bold text-ink">{t('mod.valorant.name')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('vl.subtitle')}</p>
        </div>
      </header>

      <Card className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {VL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              className={cx(
                'rounded-full px-3 py-1 text-[12px] font-medium transition',
                cat === category ? 'bg-accent text-white' : 'bg-white/5 text-muted hover:text-ink'
              )}
              onClick={() => {
                setQuery('')
                setCategory(cat)
              }}
            >
              {t(`vl.cat.${cat}`)}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            className="input !pl-9"
            value={query}
            placeholder={t('vl.searchPh')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && run(category, query)}
          />
        </div>
      </Card>

      {loading ? (
        <Card>
          <EmptyState icon={<Crosshair className="size-6" />} text={t('vl.loading')} />
        </Card>
      ) : error ? (
        <Card>
          <EmptyState icon={<Crosshair className="size-6" />} text={`${t('vl.error')} : ${error}`} />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon={<Crosshair className="size-6" />} text={t('vl.empty')} />
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {items.map((it) => (
            <Card key={it.id} className="flex flex-col gap-2 !p-3">
              {it.image ? (
                <div className="flex h-28 items-center justify-center overflow-hidden rounded-lg bg-black/20">
                  <img src={it.image} alt={it.name} className="max-h-28 max-w-full object-contain" loading="lazy" />
                </div>
              ) : (
                <div className="flex h-28 items-center justify-center rounded-lg bg-black/20 text-faint">
                  <Crosshair className="size-7" />
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-ink">{it.name}</div>
                {it.desc && <div className="mt-0.5 line-clamp-2 text-[11px] text-muted">{it.desc}</div>}
                {it.tags.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {it.tags.map((tag) => (
                      <span key={tag} className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
