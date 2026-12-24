import type { CSSProperties, ReactNode } from 'react'
import { useApp } from '../lib/store'
import { cx } from '../lib/format'

// The 1-in-a-billion easter-egg wallpaper: a cosmic "jackpot" scene behind the
// whole app (pointer-events off, respects reduceMotion). Only mounts when the
// 1B skin is the one on show. Pure CSS/gradients so it stays cheap on the GPU.

const SHOOTING: { d: string; t: string }[] = [
  { d: '0s', t: '8%' },
  { d: '4.2s', t: '26%' },
  { d: '8.5s', t: '54%' },
  { d: '12.1s', t: '72%' }
]

export function BillionFX(): ReactNode {
  const { settings } = useApp()
  if (settings.secretSkin !== 's1b') return null
  const still = settings.reduceMotion
  return (
    <div className={cx('billion-layer', still && 'still')} aria-hidden>
      <div className="billion-rays" />
      <div className="billion-nebula a" />
      <div className="billion-nebula b" />
      <div className="billion-stars far" />
      <div className="billion-stars" />
      <div className="billion-core" />
      <div className="billion-halo" />
      {!still && (
        <div className="billion-shooting">
          {SHOOTING.map((s, i) => (
            <span key={i} style={{ '--d': s.d, '--t': s.t } as CSSProperties} />
          ))}
        </div>
      )}
      <div className="billion-vignette" />
    </div>
  )
}
