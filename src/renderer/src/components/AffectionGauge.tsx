import type { ReactNode } from 'react'
import { Heart } from 'lucide-react'
import { useApp } from '../lib/store'
import { useYanLife } from '../lib/yanlife'

// A compact relationship gauge, shown in the sidebar only under the yandere
// theme. Reads the live Affection state; the heart beats faster the more she
// loves you, and a thin "emprise/grip" (corruption) line sits underneath.
export function AffectionGauge(): ReactNode {
  const { t, yandere } = useApp()
  const { life, tier, mood } = useYanLife()
  if (!yandere) return null

  const aff = Math.round(life.affection)
  const corr = Math.round(life.corruption)
  // heartbeat speed scales with affection: 1.4s (low) → 0.5s (max)
  const beat = (1.4 - (aff / 100) * 0.9).toFixed(2)

  return (
    <div className="mx-0.5 mt-1 rounded-lg border border-danger/20 bg-danger/[0.06] px-2.5 py-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-danger/90">
          <Heart
            className="size-3.5 fill-current"
            style={{ animation: `yanbeat ${beat}s ease-in-out infinite` }}
          />
          {t('yan.bond')}
        </span>
        <span className="font-love text-[12px] text-danger">{aff}%</span>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#7a0320] via-[#e11d48] to-[#ff6b8f] transition-[width] duration-700"
          style={{ width: `${aff}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted">
        <span className="font-love text-[11px] text-danger/90">{t(`yan.tier.${tier}`)}</span>
        <span className="text-faint">{t(`yan.mood.${mood}`)}</span>
      </div>

      {corr > 4 && (
        <div className="mt-1.5">
          <div className="mb-0.5 flex items-center justify-between text-[9px] uppercase tracking-wide text-faint">
            <span>{t('yan.corruption')}</span>
            <span>{corr}%</span>
          </div>
          <div className="h-[3px] overflow-hidden rounded-full bg-black/40">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#3a1018] to-[#9333ea] transition-[width] duration-700"
              style={{ width: `${corr}%` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
