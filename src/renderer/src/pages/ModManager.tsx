import { type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, SlidersHorizontal, Star } from 'lucide-react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'
import { Card, PageHeader, SectionTitle } from '../components/ui'
import { ModuleIcon } from '../components/ModuleIcon'
import { ALWAYS_VISIBLE, MODULES, sortByOrder, type ModuleId } from '@shared/modules'

export function ModManager(): ReactNode {
  const { t, settings, updateSettings } = useApp()
  const hidden = settings.hiddenModules
  const order = settings.moduleOrder

  // full list in the user's current order
  const ordered = sortByOrder(MODULES, order)

  const commitOrder = (ids: ModuleId[]): void => {
    void updateSettings({ moduleOrder: ids })
  }
  const move = (id: ModuleId, dir: -1 | 1): void => {
    const ids = ordered.map((m) => m.id)
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    commitOrder(ids)
  }
  const toggleHidden = (id: ModuleId): void => {
    if (ALWAYS_VISIBLE.includes(id)) return
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]
    void updateSettings({ hiddenModules: next })
  }
  const pinned = settings.pinnedModules
  const togglePin = (id: ModuleId): void => {
    const next = pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id]
    void updateSettings({ pinnedModules: next })
  }
  const reset = (): void => {
    void updateSettings({ hiddenModules: [], moduleOrder: [], pinnedModules: [] })
  }

  const shownCount = MODULES.filter((m) => ALWAYS_VISIBLE.includes(m.id) || !hidden.includes(m.id)).length

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<SlidersHorizontal className="size-6" />}
        title={t('mod.modmanager.name')}
        subtitle={t('mod.modmanager.desc')}
      />

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <SectionTitle title={`Modules (${shownCount}/${MODULES.length} affichés)`} />
          <button className="btn-quiet" onClick={reset} disabled={hidden.length === 0 && order.length === 0}>
            <RotateCcw className="size-4" /> Réinitialiser
          </button>
        </div>
        <p className="text-[12px] text-faint">
          Masque les modules que tu n&apos;utilises pas et réordonne-les. Les changements s&apos;appliquent tout de suite
          à la barre latérale et au tableau de bord.
        </p>

        <div className="space-y-1">
          {ordered.map((m, i) => {
            const isHidden = hidden.includes(m.id) && !ALWAYS_VISIBLE.includes(m.id)
            const locked = ALWAYS_VISIBLE.includes(m.id)
            return (
              <div
                key={m.id}
                className={cx(
                  'flex items-center gap-3 rounded-lg border border-line/[0.06] p-2.5 transition',
                  isHidden && 'opacity-50'
                )}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raised/60 text-faint">
                  <ModuleIcon name={m.icon} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">{t(m.nameKey)}</div>
                  <div className="truncate text-[11px] text-faint">{t(m.descKey)}</div>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    className={cx('btn-ghost !px-2 !py-1.5', pinned.includes(m.id) && '!text-accent')}
                    onClick={() => togglePin(m.id)}
                    title={pinned.includes(m.id) ? t('nav.unpin') : t('nav.pin')}
                  >
                    <Star className={cx('size-4', pinned.includes(m.id) && 'fill-current')} />
                  </button>
                  <button
                    className="btn-ghost !px-1.5 !py-1.5 disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => move(m.id, -1)}
                    title="Monter"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    className="btn-ghost !px-1.5 !py-1.5 disabled:opacity-30"
                    disabled={i === ordered.length - 1}
                    onClick={() => move(m.id, 1)}
                    title="Descendre"
                  >
                    <ArrowDown className="size-4" />
                  </button>
                  <button
                    className={cx('btn-ghost !px-2 !py-1.5', locked && 'opacity-30')}
                    disabled={locked}
                    onClick={() => toggleHidden(m.id)}
                    title={locked ? 'Toujours visible' : isHidden ? 'Afficher' : 'Masquer'}
                  >
                    {isHidden ? <EyeOff className="size-4" /> : <Eye className="size-4 text-accent" />}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
