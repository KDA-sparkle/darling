import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useApp } from '../lib/store'

// Hard-yandere decorative layer (only under the yandere theme, pointer-events
// off, respects reduceMotion):
//   • real anime eyes scattered everywhere, iris tracking the cursor, weeping
//     blood and blinking;
//   • a blood/heart trail that follows the mouse, and a burst on every click;
//   • creepy whispers that fade in at random spots;
//   • a global heartbeat pulse, blood drips, scanlines, glitch slices and a
//     "possession" flash when the theme switches on.

const EYES = [
  { left: '3%', top: '12%', w: 150 },
  { left: '26%', top: '4%', w: 96 },
  { left: '58%', top: '8%', w: 120 },
  { left: '88%', top: '14%', w: 110 },
  { left: '2%', top: '46%', w: 128 },
  { left: '91%', top: '44%', w: 140 },
  { left: '6%', top: '82%', w: 112 },
  { left: '33%', top: '88%', w: 90 },
  { left: '62%', top: '84%', w: 128 },
  { left: '86%', top: '78%', w: 104 },
  { left: '44%', top: '36%', w: 340 } // the big one watching from the center (index 10)
]

const WHISPERS: Record<string, string[]> = {
  fr: [
    'ne pars pas', 'je te vois', 'reste avec moi ♡', 'tu es à moi', 'regarde-moi',
    'encore…', 'ne me laisse pas', 'je sais où tu es', 'tu m\'appartiens', 'rien que nous ♡',
    'je t\'attendais', 'ne ferme pas', 'pour toujours'
  ],
  en: [
    "don't go", 'i see you', 'stay with me ♡', "you're mine", 'look at me',
    'again…', "don't leave me", 'i know where you are', 'you belong to me', 'just us ♡',
    'i waited for you', "don't close it", 'forever'
  ]
}

// Procedural cracked-glass overlay: jagged lines radiating from a few impacts.
function YanCracks(): ReactNode {
  const paths = useMemo(() => {
    const out: string[] = []
    const impacts: Array<[number, number, number, number]> = [
      [85, 13, 10, 34], // [cx, cy, rays, maxLen]
      [14, 84, 9, 30],
      [52, 46, 7, 22]
    ]
    for (const [cx, cy, rays, maxLen] of impacts) {
      for (let i = 0; i < rays; i++) {
        const ang = (Math.PI * 2 * i) / rays + Math.random() * 0.6
        let x = cx
        let y = cy
        let d = `M${cx} ${cy}`
        const segs = 3 + Math.floor(Math.random() * 3)
        const len = maxLen * (0.5 + Math.random() * 0.6)
        for (let s = 0; s < segs; s++) {
          x += Math.cos(ang) * (len / segs) + (Math.random() * 7 - 3.5)
          y += Math.sin(ang) * (len / segs) + (Math.random() * 7 - 3.5)
          d += ` L${x.toFixed(1)} ${y.toFixed(1)}`
        }
        out.push(d)
      }
    }
    return out
  }, [])
  return (
    <svg className="yan-cracks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="0.18" />
      ))}
      {[[85, 13], [14, 84], [52, 46]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="0.6" fill="rgba(255,255,255,0.8)" />
      ))}
    </svg>
  )
}

function Eye({ idx, style }: { idx: number; style: CSSProperties }): ReactNode {
  const iris = `yiris${idx}`
  const clip = `yclip${idx}`
  const big = idx === 10
  return (
    <svg className="yan-eye-svg" viewBox="0 0 120 80" style={style} aria-hidden opacity={big ? 0.14 : 0.5}>
      <defs>
        <radialGradient id={iris} cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#ff6b8f" />
          <stop offset="42%" stopColor="#e11d48" />
          <stop offset="78%" stopColor="#7a0320" />
          <stop offset="100%" stopColor="#2a0109" />
        </radialGradient>
        <clipPath id={clip}>
          <path d="M8,40 Q60,2 112,40 Q60,78 8,40 Z" />
        </clipPath>
      </defs>
      <path d="M8,40 Q60,2 112,40 Q60,78 8,40 Z" fill="#f6e7ec" />
      <g clipPath={`url(#${clip})`}>
        <path d="M12,40 Q28,34 40,38" stroke="#d11" strokeWidth="0.8" fill="none" opacity="0.5" />
        <path d="M110,42 Q94,48 82,43" stroke="#d11" strokeWidth="0.8" fill="none" opacity="0.5" />
        <path d="M16,44 Q30,46 42,43" stroke="#b00" strokeWidth="0.6" fill="none" opacity="0.4" />
        <g className="yan-iris">
          <circle cx="60" cy="40" r="23" fill={`url(#${iris})`} />
          <circle cx="60" cy="40" r="23" fill="none" stroke="#2a0109" strokeWidth="1.2" />
          <g stroke="#ff93ad" strokeWidth="0.5" opacity="0.5">
            <line x1="60" y1="20" x2="60" y2="60" />
            <line x1="40" y1="40" x2="80" y2="40" />
            <line x1="46" y1="26" x2="74" y2="54" />
            <line x1="74" y1="26" x2="46" y2="54" />
          </g>
          <circle cx="60" cy="40" r="11" fill="#140306" />
          <circle cx="54" cy="33" r="4.5" fill="#fff" opacity="0.92" />
          <circle cx="65" cy="45" r="2" fill="#fff" opacity="0.6" />
        </g>
      </g>
      <path d="M8,40 Q60,2 112,40" fill="none" stroke="#2a0710" strokeWidth="3.4" strokeLinecap="round" />
      <g stroke="#2a0710" strokeWidth="2" strokeLinecap="round">
        <line x1="20" y1="25" x2="14" y2="16" />
        <line x1="34" y1="16" x2="30" y2="5" />
        <line x1="50" y1="11" x2="48" y2="0" />
        <line x1="70" y1="11" x2="72" y2="0" />
        <line x1="86" y1="16" x2="90" y2="5" />
        <line x1="100" y1="25" x2="106" y2="16" />
      </g>
      <path d="M12,42 Q60,74 108,42" fill="none" stroke="#3a1018" strokeWidth="1.6" opacity="0.7" />
      <path className="yan-tear" d="M60,60 q-4,10 0,16 q4,-6 0,-16 Z" fill="#c1121f" />
    </svg>
  )
}

export function YandereFX(): ReactNode {
  const { yandere, settings } = useApp()
  const eyesRef = useRef<HTMLDivElement | null>(null)
  const fxRef = useRef<HTMLDivElement | null>(null)
  const [whispers, setWhispers] = useState<{ id: number; text: string; left: number; top: number }[]>([])

  // iris tracking + mouse trail + click burst
  useEffect(() => {
    if (!yandere || settings.reduceMotion) return
    const svgs = Array.from(eyesRef.current?.querySelectorAll<SVGSVGElement>('.yan-eye-svg') ?? [])
    let raf = 0
    let lastTrail = 0

    const spawn = (x: number, y: number, cls: string, glyph?: string): void => {
      const host = fxRef.current
      if (!host) return
      const el = document.createElement('span')
      el.className = cls
      el.style.left = `${x}px`
      el.style.top = `${y}px`
      if (glyph) el.textContent = glyph
      el.addEventListener('animationend', () => el.remove(), { once: true })
      host.appendChild(el)
    }

    const onMove = (e: MouseEvent): void => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        for (const svg of svgs) {
          const r = svg.getBoundingClientRect()
          const cx = r.left + r.width / 2
          const cy = r.top + r.height / 2
          const ang = Math.atan2(e.clientY - cy, e.clientX - cx)
          const dist = Math.hypot(e.clientX - cx, e.clientY - cy)
          const reach = Math.min(13, dist / 18)
          const irisEl = svg.querySelector<SVGGElement>('.yan-iris')
          if (irisEl) irisEl.style.transform = `translate(${Math.cos(ang) * reach}px, ${Math.sin(ang) * reach * 0.55}px)`
        }
      })
      const now = performance.now()
      if (now - lastTrail > 55) {
        lastTrail = now
        spawn(e.clientX + (Math.random() * 10 - 5), e.clientY + (Math.random() * 10 - 5), 'yan-trail')
      }
    }

    const onClick = (e: MouseEvent): void => {
      const glyphs = ['♥', '🔪', '🩸', '♥', '💔']
      for (let i = 0; i < 10; i++) {
        const el = document.createElement('span')
        el.className = 'yan-burst'
        const ang = (Math.PI * 2 * i) / 10 + Math.random()
        const d = 40 + Math.random() * 60
        el.style.left = `${e.clientX}px`
        el.style.top = `${e.clientY}px`
        el.style.setProperty('--dx', `${Math.cos(ang) * d}px`)
        el.style.setProperty('--dy', `${Math.sin(ang) * d}px`)
        el.textContent = glyphs[i % glyphs.length]
        el.addEventListener('animationend', () => el.remove(), { once: true })
        fxRef.current?.appendChild(el)
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('click', onClick)
      cancelAnimationFrame(raf)
      if (fxRef.current) fxRef.current.innerHTML = ''
    }
  }, [yandere, settings.reduceMotion])

  // whispers
  useEffect(() => {
    if (!yandere || settings.reduceMotion) return
    const words = WHISPERS[settings.lang] ?? WHISPERS.fr
    let n = 0
    const tick = (): void => {
      const id = ++n
      const text = words[Math.floor(Math.random() * words.length)]
      const left = 8 + Math.random() * 74
      const top = 14 + Math.random() * 68
      setWhispers((w) => [...w, { id, text, left, top }])
      window.setTimeout(() => setWhispers((w) => w.filter((x) => x.id !== id)), 3600)
    }
    const iv = window.setInterval(tick, 3200)
    const first = window.setTimeout(tick, 900)
    return () => {
      window.clearInterval(iv)
      window.clearTimeout(first)
    }
  }, [yandere, settings.reduceMotion, settings.lang])

  if (!yandere) return null

  const motes = ['♥', '🔪', '💔', '♥', '🩸', '♥']

  return (
    <div className="yan-layer" aria-hidden>
      {/* possession flash on theme switch */}
      {!settings.reduceMotion && <div className="yan-flash" aria-hidden />}

      {/* heartbeat glow + crimson wash + vignette + cracked glass */}
      <div className="yan-pulse" aria-hidden />
      <div className="yan-wash" aria-hidden />
      <YanCracks />

      {/* corruption overlay, intensity scales with the emprise meter */}
      <div className="yan-corrupt" aria-hidden />
      {!settings.reduceMotion && <div className="yan-corrupt-tear" aria-hidden />}

      {/* glitch slices */}
      {!settings.reduceMotion && (
        <div className="yan-slices" aria-hidden>
          <span className="yan-slice" style={{ animationDelay: '0s' }} />
          <span className="yan-slice" style={{ animationDelay: '2.3s' }} />
          <span className="yan-slice" style={{ animationDelay: '4.1s' }} />
        </div>
      )}

      {/* blood dripping from the top edge */}
      {!settings.reduceMotion && (
        <div className="yan-drips" aria-hidden>
          {Array.from({ length: 14 }).map((_, i) => (
            <span
              key={i}
              className="yan-drip"
              style={{
                left: `${(i * 7.3 + 2) % 100}%`,
                height: `${30 + (i % 5) * 26}px`,
                animationDuration: `${4 + (i % 6)}s`,
                animationDelay: `${(i % 7) * 0.8}s`
              }}
            />
          ))}
        </div>
      )}

      {/* the watching eyes */}
      <div ref={eyesRef} className="yan-eyes" aria-hidden>
        {EYES.map((e, i) => (
          <Eye key={i} idx={i} style={{ left: e.left, top: e.top, width: e.w, animationDelay: `${i * 0.7}s` }} />
        ))}
      </div>

      {/* whispers */}
      <div className="yan-eyes" aria-hidden>
        {whispers.map((w) => (
          <span key={w.id} className="yan-whisper font-love" style={{ left: `${w.left}%`, top: `${w.top}%` }}>
            {w.text}
          </span>
        ))}
      </div>

      {/* floating hearts / knives */}
      {!settings.reduceMotion && (
        <div className="yan-hearts" aria-hidden>
          {Array.from({ length: 16 }).map((_, i) => (
            <span
              key={i}
              className="yan-heart"
              style={{
                left: `${(i * 7 + 3) % 100}%`,
                fontSize: `${12 + (i % 5) * 6}px`,
                animationDuration: `${8 + (i % 6) * 2}s`,
                animationDelay: `${i * 1.1}s`
              }}
            >
              {motes[i % motes.length]}
            </span>
          ))}
        </div>
      )}

      {/* mouse trail + click bursts get appended here */}
      <div ref={fxRef} className="yan-fx" aria-hidden />
    </div>
  )
}

/**
 * Renders text that glitches (RGB-split jitter + skew) only under the yandere
 * theme; plain text otherwise. Gradient fill is inherited from the parent class.
 */
export function GlitchText({ children, className }: { children: string; className?: string }): ReactNode {
  const { yandere } = useApp()
  return (
    <span className={yandere ? `glitch-on ${className ?? ''}` : className} data-text={yandere ? children : undefined}>
      {children}
    </span>
  )
}
