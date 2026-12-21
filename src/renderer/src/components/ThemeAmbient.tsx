import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { useApp } from '../lib/store'

// Ambient decorative sky per theme (pointer-events off, aria-hidden, animated
// but calmed down under reduceMotion). Each theme gets its own celestial
// identity, mounted the same way as the yandere layer:
//   • obsidian  -> a black hole: event horizon, spinning accretion disk,
//                  photon ring and stars spiralling inward;
//   • midnight  -> a glowing moon, a drifting twinkling starfield and the
//                  occasional shooting star;
//   • crimson   -> a dark blood-red sun/moon with a slow corona breath and a
//                  low red haze, layered under the existing film-noir wash;
//   • cyber     -> a neon perspective grid with scanning sweep and faint
//                  digital rain.
// All of it sits behind the app chrome (z-0; content is z-10).

function rand(seed: number): number {
  // deterministic pseudo-random so positions are stable across re-renders
  const x = Math.sin(seed * 999.17) * 43758.5453
  return x - Math.floor(x)
}

function ObsidianSky({ motion }: { motion: boolean }): ReactNode {
  const infall = useMemo(
    () =>
      Array.from({ length: 12 }).map((_, i) => ({
        angle: rand(i + 1) * 360,
        delay: rand(i + 7) * 9,
        dur: 7 + rand(i + 13) * 6,
        size: 1.5 + rand(i + 21) * 2
      })),
    []
  )
  return (
    <div className="bh-wrap" aria-hidden>
      <div className="bh-haze" />
      <div className={motion ? 'bh-disk bh-disk-spin' : 'bh-disk'} />
      <div className="bh-ring" />
      <div className="bh-core" />
      {motion && (
        <div className="bh-infall">
          {infall.map((p, i) => (
            <span
              key={i}
              className="bh-star"
              style={
                {
                  '--a': `${p.angle}deg`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animationDelay: `${p.delay}s`,
                  animationDuration: `${p.dur}s`
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
    </div>
  )
}

function MidnightSky({ motion }: { motion: boolean }): ReactNode {
  const stars = useMemo(
    () =>
      Array.from({ length: 48 }).map((_, i) => ({
        left: rand(i + 2) * 100,
        top: rand(i + 50) * 78,
        size: 1 + rand(i + 90) * 2.2,
        delay: rand(i + 120) * 5,
        dur: 2.5 + rand(i + 160) * 4
      })),
    []
  )
  return (
    <div className="mn-wrap" aria-hidden>
      <div className="mn-moon">
        <span className="mn-crater" style={{ left: '28%', top: '32%', width: '16%', height: '16%' }} />
        <span className="mn-crater" style={{ left: '56%', top: '52%', width: '22%', height: '22%' }} />
        <span className="mn-crater" style={{ left: '44%', top: '18%', width: '10%', height: '10%' }} />
      </div>
      <div className="mn-stars">
        {stars.map((s, i) => (
          <span
            key={i}
            className={motion ? 'mn-star mn-twinkle' : 'mn-star'}
            style={{
              left: `${s.left}%`,
              top: `${s.top}%`,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: `${s.delay}s`,
              animationDuration: `${s.dur}s`
            }}
          />
        ))}
      </div>
      {motion && (
        <div className="mn-shooting">
          <span className="mn-shoot" style={{ animationDelay: '2s' }} />
          <span className="mn-shoot" style={{ top: '26%', animationDelay: '9s' }} />
          <span className="mn-shoot" style={{ top: '8%', animationDelay: '15s' }} />
        </div>
      )}
    </div>
  )
}

function CrimsonSky({ motion }: { motion: boolean }): ReactNode {
  return (
    <div className="cr-wrap" aria-hidden>
      <div className={motion ? 'cr-sun cr-breathe' : 'cr-sun'}>
        <span className="cr-blot" style={{ left: '30%', top: '34%', width: '18%', height: '18%' }} />
        <span className="cr-blot" style={{ left: '58%', top: '56%', width: '14%', height: '14%' }} />
      </div>
      <div className="cr-haze" />
    </div>
  )
}

function CyberSky({ motion }: { motion: boolean }): ReactNode {
  const rain = useMemo(
    () =>
      Array.from({ length: 16 }).map((_, i) => ({
        left: (i * 6.3 + rand(i + 3) * 3) % 100,
        delay: rand(i + 40) * 6,
        dur: 4 + rand(i + 70) * 5,
        h: 60 + rand(i + 100) * 120
      })),
    []
  )
  return (
    <div className="cy-wrap" aria-hidden>
      <div className="cy-glow" />
      <div className={motion ? 'cy-grid cy-grid-scroll' : 'cy-grid'} />
      {motion && <div className="cy-sweep" />}
      {motion && (
        <div className="cy-rain">
          {rain.map((r, i) => (
            <span
              key={i}
              className="cy-drop"
              style={{
                left: `${r.left}%`,
                height: `${r.h}px`,
                animationDelay: `${r.delay}s`,
                animationDuration: `${r.dur}s`
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ThemeAmbient(): ReactNode {
  const { settings } = useApp()
  const theme = settings.theme
  const motion = !settings.reduceMotion

  // Yandere keeps its own dedicated layer (YandereFX).
  if (theme !== 'obsidian' && theme !== 'midnight' && theme !== 'crimson' && theme !== 'cyber') return null

  return (
    <div className={`fx-sky fx-sky-${theme}`} aria-hidden>
      {theme === 'obsidian' && <ObsidianSky motion={motion} />}
      {theme === 'midnight' && <MidnightSky motion={motion} />}
      {theme === 'crimson' && <CrimsonSky motion={motion} />}
      {theme === 'cyber' && <CyberSky motion={motion} />}
    </div>
  )
}
