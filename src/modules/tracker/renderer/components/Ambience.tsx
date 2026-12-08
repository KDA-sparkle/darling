import { useEffect, useMemo, useRef } from 'react'
import { Icon } from './Icons'

/**
 * Full yandere ambience: blood blobs, a tech grid, rising embers, film grain, a
 * breathing + beating red heartbeat, blood drips, obsessive whispers, several
 * pairs of watching eyes that follow the cursor, a trail of hearts behind the
 * cursor, and slow-rising (sometimes broken) hearts. Decorative, non-interactive,
 * reduced-motion aware.
 */
const EYES = [
  { left: '6%', top: '22%', delay: '0s', scale: 0.9 },
  { left: '88%', top: '16%', delay: '1.7s', scale: 0.75 },
  { left: '12%', top: '72%', delay: '3.1s', scale: 0.8 },
  { left: '82%', top: '66%', delay: '2.3s', scale: 1 },
  { left: '48%', top: '86%', delay: '4.2s', scale: 0.7 }
]

const WHISPERS = [
  'mine', 'rien que toi', "don't leave", 'je te vois', 'forever', 'look at me',
  'reste', "you're mine", 'à moi', 'ne pars pas', 'i see you', 'toujours', 'mine ♡ mine ♡ mine'
]

function EyePair({ left, top, delay, scale }: { left: string; top: string; delay: string; scale: number }) {
  return (
    <svg
      className="fx-eyes"
      width="120"
      height="46"
      viewBox="0 0 120 46"
      fill="none"
      style={{ left, top, transform: `scale(${scale})` }}
    >
      <g className="fx-blinker" style={{ animationDelay: delay }}>
        {[20, 100].map((cx) => (
          <g key={cx}>
            <ellipse cx={cx} cy="23" rx="18" ry="11.5" fill="rgb(8 1 5)" stroke="rgb(var(--accent) / 0.5)" strokeWidth="1" />
            <circle className="fx-pupil" cx={cx} cy="23" r="7" fill="rgb(var(--accent))" />
            <circle className="fx-pupil" cx={cx} cy="23" r="2.6" fill="rgb(10 0 6)" />
            <circle cx={cx + 2.4} cy="20.4" r="1.4" fill="rgb(255 255 255 / 0.85)" />
          </g>
        ))}
      </g>
    </svg>
  )
}

export function Ambience() {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

  const hearts = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const r = (s: number) => {
          const x = Math.sin((i + 1) * s) * 10000
          return x - Math.floor(x)
        }
        return {
          left: `${Math.round(r(78.233) * 100)}%`,
          size: 14 + Math.round(r(12.9) * 38),
          duration: 17 + Math.round(r(3.1) * 20),
          delay: -Math.round(r(27.1) * 32),
          opacity: 0.05 + r(9.7) * 0.09,
          scale: 0.7 + r(5.3) * 0.9,
          broken: r(4.2) > 0.72
        }
      }),
    []
  )
  const drips = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => ({
        left: `${6 + ((i * 13 + 5) % 90)}%`,
        dd: `${7 + ((i * 1.7) % 6)}s`,
        ddl: `${-(i * 1.3) % 9}s`
      })),
    []
  )
  const whispers = useMemo(
    () =>
      WHISPERS.map((text, i) => ({
        text,
        left: `${(i * 37 + 7) % 86}%`,
        top: `${(i * 23 + 11) % 82}%`,
        size: 22 + ((i * 7) % 40),
        wd: `${13 + ((i * 2.3) % 10)}s`,
        wdl: `${-(i * 1.9) % 12}s`
      })),
    []
  )

  // Cursor light, per-eye pupil tracking, and a heart trail.
  useEffect(() => {
    if (reduce) return
    const root = rootRef.current
    if (!root) return
    let lastTrail = 0
    const onMove = (e: PointerEvent) => {
      root.style.setProperty('--mx', `${e.clientX}px`)
      root.style.setProperty('--my', `${e.clientY}px`)
      // Every eye leans toward the cursor.
      root.querySelectorAll<SVGSVGElement>('.fx-eyes').forEach((eye) => {
        const r = eye.getBoundingClientRect()
        const ang = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2))
        eye.style.setProperty('--px', `${Math.cos(ang) * 4}px`)
        eye.style.setProperty('--py', `${Math.sin(ang) * 3}px`)
      })
      // Heart trail, throttled.
      const now = performance.now()
      if (now - lastTrail > 85) {
        lastTrail = now
        const h = document.createElement('div')
        h.className = 'heart-trail'
        h.style.left = `${e.clientX}px`
        h.style.top = `${e.clientY}px`
        h.style.setProperty('--r', `${(Math.random() - 0.5) * 50}deg`)
        const s = 8 + Math.random() * 8
        h.innerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5 4.2 12.8a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l1.3 1.3 1.3-1.3a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z"/></svg>`
        document.body.appendChild(h)
        setTimeout(() => h.remove(), 950)
      }
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [reduce])

  // Rising embers (twinkling specks, pushed by the cursor).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || reduce) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const cssVar = (name: string, fallback: string) =>
      getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
    const accent = cssVar('--accent', '255 77 141')
    const danger = cssVar('--danger', '255 45 85')

    let w = 0
    let h = 0
    let dpr = 1
    type Ember = { x: number; y: number; vx: number; vy: number; r: number; tw: number; hot: boolean }
    let embers: Ember[] = []
    const mouse = { x: -1e4, y: -1e4 }
    const spawn = (atBottom = false): Ember => ({
      x: Math.random() * w,
      y: atBottom ? h + Math.random() * 40 : Math.random() * h,
      vx: (Math.random() - 0.5) * 0.25 * dpr,
      vy: -(0.25 + Math.random() * 0.55) * dpr,
      r: (Math.random() * 1.6 + 0.6) * dpr,
      tw: Math.random() * Math.PI * 2,
      hot: Math.random() > 0.7
    })
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 2)
      w = canvas.width = innerWidth * dpr
      h = canvas.height = innerHeight * dpr
      const n = Math.min(70, Math.floor((innerWidth * innerHeight) / 20000))
      embers = Array.from({ length: n }, () => spawn())
    }
    resize()
    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX * dpr
      mouse.y = e.clientY * dpr
    }
    const onLeave = () => {
      mouse.x = mouse.y = -1e4
    }
    addEventListener('resize', resize)
    addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerleave', onLeave)
    let raf = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      if (document.hidden) return
      ctx.clearRect(0, 0, w, h)
      const push = 140 * dpr
      for (const p of embers) {
        p.x += p.vx
        p.y += p.vy
        p.tw += 0.05
        const dx = p.x - mouse.x
        const dy = p.y - mouse.y
        const d = Math.hypot(dx, dy)
        if (d < push && d > 0) {
          p.x += (dx / d) * 0.7 * dpr
          p.y += (dy / d) * 0.7 * dpr
        }
        if (p.y < -10) Object.assign(p, spawn(true))
        if (p.x < -10) p.x = w + 10
        else if (p.x > w + 10) p.x = -10
        const alpha = 0.3 + (Math.sin(p.tw) * 0.5 + 0.5) * 0.5
        const col = p.hot ? danger : accent
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgb(${col} / ${alpha})`
        ctx.shadowBlur = 8 * dpr
        ctx.shadowColor = `rgb(${col} / 0.9)`
        ctx.fill()
      }
      ctx.shadowBlur = 0
    }
    frame()
    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('resize', resize)
      removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
    }
  }, [reduce])

  return (
    <div ref={rootRef} className="fx" aria-hidden="true">
      <div className="fx-blob fx-b1" />
      <div className="fx-blob fx-b2" />
      <div className="fx-blob fx-b3" />
      <div className="fx-grid" />
      <canvas ref={canvasRef} className="fx-net" />
      <div className="fx-pulse" />
      {whispers.map((wsp, i) => (
        <span
          key={i}
          className="fx-whisper font-display"
          style={{ left: wsp.left, top: wsp.top, fontSize: wsp.size, ['--wd' as string]: wsp.wd, ['--wdl' as string]: wsp.wdl }}
        >
          {wsp.text}
        </span>
      ))}
      {!reduce && drips.map((d, i) => <div key={i} className="fx-drip" style={{ left: d.left, ['--dd' as string]: d.dd, ['--ddl' as string]: d.ddl }} />)}
      {!reduce && EYES.map((e, i) => <EyePair key={i} left={e.left} top={e.top} delay={e.delay} scale={e.scale} />)}
      <div className="fx-breath" />
      <div className="fx-grain" />
      {!reduce && <div className="fx-cursor" />}
      {hearts.map((hh, i) => {
        const Shape = hh.broken ? Icon.HeartBroken : Icon.Heart
        return (
          <Shape
            key={i}
            {...(hh.broken ? {} : { filled: true })}
            size={hh.size}
            className="absolute bottom-0 text-accent"
            style={{
              left: hh.left,
              ['--s' as string]: String(hh.scale),
              ['--o' as string]: String(hh.opacity),
              animation: `floatHeart ${hh.duration}s linear ${hh.delay}s infinite`,
              filter: 'drop-shadow(0 0 6px rgb(var(--accent) / 0.5))'
            }}
          />
        )
      })}
    </div>
  )
}
