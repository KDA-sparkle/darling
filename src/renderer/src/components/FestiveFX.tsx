import { useEffect, useRef, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import { festiveActive } from '@shared/festive'

/*
 * Seasonal Christmas overlay, drawn on ONE viewport canvas above the app chrome
 * (pointer-events off, so nothing is blocked). It frames the window rather than
 * covering it: a string of twinkling lights along the top edge, drifting snow
 * over everything, and a low night scene at the bottom (parallax snowy hills,
 * pine trees, a little chalet with a warm flickering window and chimney smoke)
 * under a soft moon. Everything freezes to a single still frame when
 * reduceMotion is on, and the loop pauses while the window is hidden.
 *
 * It is purely decorative and sits over whatever theme is active. Shown per the
 * `festive` setting: 'auto' during the Christmas period, 'on' always, 'off'
 * never (see shared/festive).
 */

const TAU = Math.PI * 2

interface Flake {
  x: number
  y: number
  r: number
  sp: number
  sway: number
  ph: number
  a: number
}
interface Puff {
  x: number
  y: number
  r: number
  life: number
  max: number
}

function createScene(canvas: HTMLCanvasElement): {
  resize(w: number, h: number, dpr: number): void
  frame(t: number): void
} {
  let ctx: CanvasRenderingContext2D | null = null
  let W = 2
  let H = 2
  let last = 0
  let flakes: Flake[] = []
  let puffs: Puff[] = []
  let nextPuff = 0

  const BULB_COLORS = ['#ff5a63', '#ffd36b', '#6fe08a', '#6cc6ff', '#c58bff']

  const seedFlakes = (): void => {
    const count = Math.round((W * H) / 14000) // density scales with area
    flakes = Array.from({ length: Math.max(40, Math.min(240, count)) }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 0.8 + Math.random() * 2.4,
      sp: 12 + Math.random() * 34,
      sway: 6 + Math.random() * 18,
      ph: Math.random() * TAU,
      a: 0.35 + Math.random() * 0.5
    }))
  }

  // Wire height at x: a repeating catenary-ish swag so it reads as a garland.
  const SPAN = 150
  const TOP = 5
  const SAG = 17
  const wireY = (x: number): number => TOP + SAG * Math.sin(Math.PI * ((x % SPAN) / SPAN))

  const drawMoon = (): void => {
    if (!ctx) return
    const mx = W * 0.84
    const my = H * 0.15
    const R = Math.max(26, Math.min(W, H) * 0.055)
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    const halo = ctx.createRadialGradient(mx, my, R * 0.4, mx, my, R * 3.4)
    halo.addColorStop(0, 'rgba(206,220,255,0.30)')
    halo.addColorStop(1, 'rgba(206,220,255,0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(mx, my, R * 3.4, 0, TAU)
    ctx.fill()
    ctx.restore()
    const body = ctx.createRadialGradient(mx - R * 0.3, my - R * 0.3, R * 0.2, mx, my, R)
    body.addColorStop(0, 'rgba(249,250,244,0.92)')
    body.addColorStop(1, 'rgba(197,205,224,0.78)')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.arc(mx, my, R, 0, TAU)
    ctx.fill()
    // a couple of soft craters for relief
    ctx.fillStyle = 'rgba(150,160,186,0.35)'
    for (const [dx, dy, dr] of [
      [-0.28, -0.12, 0.17],
      [0.2, 0.22, 0.13],
      [0.1, -0.3, 0.09]
    ]) {
      ctx.beginPath()
      ctx.arc(mx + dx * R, my + dy * R, dr * R, 0, TAU)
      ctx.fill()
    }
  }

  // One snowy hill as a filled wave anchored to the bottom.
  const hill = (baseY: number, amp: number, step: number, phase: number, fill: string, cap: string): void => {
    if (!ctx) return
    ctx.beginPath()
    ctx.moveTo(0, H)
    ctx.lineTo(0, baseY)
    for (let x = 0; x <= W; x += step) {
      const y = baseY + Math.sin(x / step + phase) * amp
      ctx.lineTo(x, y)
    }
    ctx.lineTo(W, H)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    // bright snow rim along the crest
    ctx.beginPath()
    for (let x = 0; x <= W; x += step) {
      const y = baseY + Math.sin(x / step + phase) * amp
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = cap
    ctx.lineWidth = 2
    ctx.stroke()
  }

  const tree = (x: number, groundY: number, h: number): void => {
    if (!ctx) return
    const w = h * 0.5
    ctx.fillStyle = 'rgba(16,30,30,0.9)'
    for (let i = 0; i < 3; i++) {
      const ty = groundY - (h * i) / 3.2
      const tw = w * (1 - i * 0.26)
      ctx.beginPath()
      ctx.moveTo(x, ty - h * 0.42)
      ctx.lineTo(x - tw / 2, ty)
      ctx.lineTo(x + tw / 2, ty)
      ctx.closePath()
      ctx.fill()
    }
    // snow dusting
    ctx.strokeStyle = 'rgba(234,242,255,0.75)'
    ctx.lineWidth = 1.5
    for (let i = 0; i < 3; i++) {
      const ty = groundY - (h * i) / 3.2
      const tw = w * (1 - i * 0.26)
      ctx.beginPath()
      ctx.moveTo(x - tw / 2, ty)
      ctx.lineTo(x, ty - h * 0.42)
      ctx.stroke()
    }
  }

  const chalet = (x: number, groundY: number, s: number, t: number): void => {
    if (!ctx) return
    const bw = s
    const bh = s * 0.72
    const top = groundY - bh
    // body
    ctx.fillStyle = 'rgba(40,30,26,0.95)'
    ctx.fillRect(x - bw / 2, top, bw, bh)
    // roof
    ctx.fillStyle = 'rgba(28,20,18,0.97)'
    ctx.beginPath()
    ctx.moveTo(x - bw * 0.62, top)
    ctx.lineTo(x, top - bh * 0.6)
    ctx.lineTo(x + bw * 0.62, top)
    ctx.closePath()
    ctx.fill()
    // snow on the roof
    ctx.fillStyle = 'rgba(240,246,255,0.95)'
    ctx.beginPath()
    ctx.moveTo(x - bw * 0.62, top)
    ctx.lineTo(x, top - bh * 0.6)
    ctx.lineTo(x + bw * 0.1, top - bh * 0.32)
    ctx.lineTo(x - bw * 0.3, top)
    ctx.closePath()
    ctx.fill()
    // warm window, gently flickering
    const flick = 0.75 + 0.25 * Math.sin(t * 3.1) * Math.sin(t * 1.3)
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    const gw = ctx.createRadialGradient(x, top + bh * 0.52, 1, x, top + bh * 0.52, bw * 0.5)
    gw.addColorStop(0, `rgba(255,205,110,${(0.85 * flick).toFixed(3)})`)
    gw.addColorStop(1, 'rgba(255,205,110,0)')
    ctx.fillStyle = gw
    ctx.fillRect(x - bw * 0.5, top + bh * 0.1, bw, bh)
    ctx.restore()
    ctx.fillStyle = `rgba(255,214,130,${(0.9 * flick).toFixed(3)})`
    ctx.fillRect(x - bw * 0.16, top + bh * 0.36, bw * 0.32, bh * 0.34)
    // chimney
    ctx.fillStyle = 'rgba(34,25,22,0.97)'
    ctx.fillRect(x + bw * 0.26, top - bh * 0.36, bw * 0.12, bh * 0.34)
  }

  const drawGarland = (t: number): void => {
    if (!ctx) return
    // wire
    ctx.beginPath()
    for (let x = 0; x <= W; x += 6) {
      const y = wireY(x)
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = 'rgba(30,42,30,0.7)'
    ctx.lineWidth = 1.6
    ctx.stroke()
    // bulbs
    let i = 0
    for (let x = 14; x < W; x += 26) {
      const y = wireY(x) + 3
      const col = BULB_COLORS[i % BULB_COLORS.length]
      const tw = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.1)
      ctx.strokeStyle = 'rgba(30,42,30,0.7)'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(x, wireY(x))
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const glow = ctx.createRadialGradient(x, y + 3, 0.5, x, y + 3, 11)
      glow.addColorStop(0, col)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.35 + 0.5 * tw
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(x, y + 3, 11, 0, TAU)
      ctx.fill()
      ctx.restore()
      ctx.globalAlpha = 0.7 + 0.3 * tw
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.arc(x, y + 3, 2.6, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
      i++
    }
  }

  return {
    resize(w, h, dpr) {
      const DPR = Math.min(dpr, 2)
      W = Math.max(2, Math.round(w))
      H = Math.max(2, Math.round(h))
      canvas.width = Math.round(W * DPR)
      canvas.height = Math.round(H * DPR)
      ctx = canvas.getContext('2d')
      ctx?.setTransform(DPR, 0, 0, DPR, 0, 0)
      seedFlakes()
      puffs = []
      nextPuff = 0
    },
    frame(t) {
      if (!ctx) return
      const dt = Math.min(0.05, Math.max(0, t - last))
      last = t
      ctx.clearRect(0, 0, W, H)

      drawMoon()

      // ---- bottom night scene -------------------------------------------
      const groundY = H - Math.max(60, Math.min(120, H * 0.13))
      // back hill
      hill(groundY + 26, 10, 46, 0.6, 'rgba(38,52,86,0.55)', 'rgba(210,224,255,0.5)')
      // mid trees
      tree(W * 0.12, groundY + 18, 46)
      tree(W * 0.2, groundY + 22, 34)
      tree(W * 0.86, groundY + 20, 40)
      tree(W * 0.93, groundY + 24, 30)
      // chalet
      const cs = Math.max(48, Math.min(78, W * 0.06))
      chalet(W * 0.74, groundY + 20, cs, t)
      // chimney smoke
      nextPuff -= dt
      if (nextPuff <= 0) {
        nextPuff = 0.9 + Math.random() * 0.6
        puffs.push({ x: W * 0.74 + cs * 0.32, y: groundY + 20 - cs * 0.72 - cs * 0.2, r: 3, life: 0, max: 4 + Math.random() * 2 })
      }
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i]
        p.life += dt
        if (p.life > p.max) {
          puffs.splice(i, 1)
          continue
        }
        const k = p.life / p.max
        const yy = p.y - k * cs * 0.9
        const rr = p.r + k * cs * 0.3
        ctx.fillStyle = `rgba(210,216,230,${(0.18 * (1 - k)).toFixed(3)})`
        ctx.beginPath()
        ctx.arc(p.x + Math.sin(p.life * 2) * 4, yy, rr, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
      // front hill (snow bank)
      hill(groundY + 40, 8, 60, 2.1, 'rgba(26,39,66,0.72)', 'rgba(232,240,255,0.7)')

      // ---- snow ----------------------------------------------------------
      ctx.fillStyle = 'rgba(255,255,255,0.9)'
      for (const f of flakes) {
        f.y += f.sp * dt
        f.ph += dt
        const fx = f.x + Math.sin(f.ph) * f.sway
        if (f.y > H + 4) {
          f.y = -4
          f.x = Math.random() * W
        }
        ctx.globalAlpha = f.a
        ctx.beginPath()
        ctx.arc(fx, f.y, f.r, 0, TAU)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      // ---- top garland ---------------------------------------------------
      drawGarland(t)
    }
  }
}

function FestiveCanvas({ reduceMotion }: { reduceMotion: boolean }): ReactNode {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let scene: ReturnType<typeof createScene> | null = null
    try {
      scene = createScene(canvas)
    } catch (err) {
      console.warn('[FestiveFX] renderer failed:', err)
      return
    }

    const resize = (): void => {
      const w = canvas.clientWidth || window.innerWidth
      const h = canvas.clientHeight || window.innerHeight
      scene?.resize(w, h, window.devicePixelRatio || 1)
    }
    resize()
    window.addEventListener('resize', resize)

    let raf = 0
    let running = false
    const start = performance.now()
    const loop = (): void => {
      if (!running) return
      scene?.frame((performance.now() - start) / 1000)
      if (!document.hidden) raf = requestAnimationFrame(loop)
      else running = false
    }
    if (reduceMotion) {
      scene.frame(4)
    } else {
      running = true
      raf = requestAnimationFrame(loop)
    }

    const onVis = (): void => {
      if (document.hidden) {
        running = false
        cancelAnimationFrame(raf)
      } else if (!reduceMotion && !running) {
        running = true
        raf = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [reduceMotion])

  return <canvas ref={ref} aria-hidden />
}

export function FestiveFX(): ReactNode {
  const { settings } = useApp()
  // Leave the ultra-rare secret skins pristine: no festive overlay on top of them.
  if (settings.secretSkin !== 'none') return null
  if (!festiveActive(settings.festive)) return null
  return (
    <div className="fx-festive" aria-hidden>
      <FestiveCanvas reduceMotion={settings.reduceMotion} />
    </div>
  )
}
