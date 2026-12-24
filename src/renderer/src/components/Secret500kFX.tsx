import type { CSSProperties, ReactNode } from 'react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'

// The 1-in-500k "Rose Noire" wallpaper: petals drifting down and hearts rising
// over a wine bloom, behind the whole app (pointer-events off, respects
// reduceMotion). Only mounts when the 500k skin is the one on show. Pure
// CSS/gradients so it stays cheap on the GPU.

const PETALS: { x: string; d: string; dur: string; drift: string }[] = [
  { x: '6%', d: '0s', dur: '12s', drift: '48px' },
  { x: '18%', d: '2.4s', dur: '14s', drift: '-36px' },
  { x: '30%', d: '5.1s', dur: '11s', drift: '60px' },
  { x: '43%', d: '1.2s', dur: '15s', drift: '-52px' },
  { x: '55%', d: '6.3s', dur: '13s', drift: '40px' },
  { x: '67%', d: '3.6s', dur: '12.5s', drift: '-44px' },
  { x: '79%', d: '0.8s', dur: '14.5s', drift: '54px' },
  { x: '90%', d: '4.7s', dur: '11.5s', drift: '-38px' }
]

const HEARTS: { x: string; d: string; dur: string; s: string }[] = [
  { x: '14%', d: '1.5s', dur: '16s', s: '15px' },
  { x: '38%', d: '6s', dur: '18s', s: '20px' },
  { x: '60%', d: '3s', dur: '15s', s: '14px' },
  { x: '82%', d: '8s', dur: '19s', s: '18px' }
]

export function Secret500kFX(): ReactNode {
  const { settings } = useApp()
  if (settings.secretSkin !== 's500k') return null
  const still = settings.reduceMotion
  return (
    <div className={cx('s500-layer', still && 'still')} aria-hidden>
      <div className="s500-bloom" />
      {!still && (
        <div className="s500-petals">
          {PETALS.map((p, i) => (
            <span key={i} style={{ '--x': p.x, '--d': p.d, '--dur': p.dur, '--drift': p.drift } as CSSProperties} />
          ))}
        </div>
      )}
      {!still && (
        <div className="s500-hearts">
          {HEARTS.map((h, i) => (
            <span key={i} style={{ '--x': h.x, '--d': h.d, '--dur': h.dur, '--s': h.s } as CSSProperties} />
          ))}
        </div>
      )}
      <div className="s500-vignette" />
    </div>
  )
}
