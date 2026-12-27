import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import { festiveActive } from '@shared/festive'

/*
 * Seasonal Christmas backdrop, drawn BEHIND the page content (the sidebar and the
 * title bar stay untouched): a pine garland with warm bulbs under the title bar,
 * snow in three depths, and a low night scene (snowy hills, firs, a chalet).
 *
 * Three canvases: the garland strip and the bottom scene are painted once per
 * size or theme, only the snow, the glows and the smoke are redrawn (30 fps).
 * The garland and the bottom scene fade while page content passes over them. reduceMotion keeps a still
 * frame and the loop stops while the window is hidden. Shown per the `festive`
 * setting: 'auto' during the Christmas period, 'on' always, 'off' never (see
 * shared/festive).
 */

const TAU = Math.PI * 2
const FRAME_MS = 1000 / 31
const BULBS = ['#ffd47a', '#ff6b61', '#ffd47a', '#63cf95']
const GARLAND_H = 48
const DIMMED = 0.1 // decoration under page content: text keeps its contrast

const DARK = {
  light: false,
  hills: [
    ['rgba(72,94,148,0.30)', 'rgba(40,54,92,0.14)', 'rgba(170,192,240,0.10)'],
    ['rgba(52,68,108,0.72)', 'rgba(24,32,56,0.60)', 'rgba(184,204,248,0.16)'],
    ['rgba(78,96,142,0.82)', 'rgba(28,36,62,0.80)', 'rgba(214,228,255,0.24)']
  ],
  farFir: '#26365a',
  fir: '#1c3b3a',
  firSnow: 'rgba(196,214,246,0.78)',
  trunk: '#2b211f',
  wall: '#4a332b',
  wallLine: 'rgba(0,0,0,0.28)',
  wood: '#2a1c19',
  roofSnow: '#c9d7f2',
  wire: '#2f5443',
  needle: 'rgba(92,146,112,0.75)',
  moon: 'rgba(230,234,246,0.80)',
  moonHalo: 'rgba(180,200,255,0.16)',
  flake: '#eef4ff',
  smoke: '#aab4cc',
  snowAlpha: 1
}

const LIGHT: typeof DARK = {
  light: true,
  hills: [
    ['rgba(196,211,240,0.55)', 'rgba(214,224,245,0.25)', 'rgba(150,172,218,0.35)'],
    ['rgba(205,219,245,0.90)', 'rgba(226,234,249,0.75)', 'rgba(139,163,214,0.45)'],
    ['rgba(255,255,255,0.96)', 'rgba(218,228,247,0.95)', 'rgba(139,163,214,0.55)']
  ],
  farFir: '#b4c6dd',
  fir: '#6f9690',
  firSnow: 'rgba(255,255,255,0.95)',
  trunk: '#8d7268',
  wall: '#a87d68',
  wallLine: 'rgba(70,40,30,0.22)',
  wood: '#7a564a',
  roofSnow: '#ffffff',
  wire: '#587f6c',
  needle: 'rgba(88,128,108,0.65)',
  moon: 'rgba(196,208,234,0.75)',
  moonHalo: 'rgba(140,164,220,0.14)',
  flake: '#8ea6d4',
  smoke: '#9aa8c4',
  snowAlpha: 0.85
}

type Palette = typeof DARK

/** Light or dark scenery, read from the page colour of whatever theme is active. */
function readPalette(): Palette {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg')
  const [r = 0, g = 0, b = 0] = bg.trim().split(/[\s,]+/).map(Number)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? LIGHT : DARK
}

/** A round soft dot, pre-rendered once and stamped with drawImage. */
function softDot(color: string, core: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  if (!g) return c
  const fade = g.createRadialGradient(32, 32, 32 * core, 32, 32, 32)
  fade.addColorStop(0, 'rgba(0,0,0,1)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 64, 64)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, 64, 64)
  return c
}

interface Flake {
  x: number // 0..1 of the width, so a resize never reshuffles the snow
  y: number
  r: number
  sp: number
  sway: number
  ph: number
  a: number
}

// Three depths: a few large soft flakes near, many small faint ones far.
const makeFlake = (i: number): Flake => {
  const depth = i % 7 === 0 ? 2 : i % 7 < 3 ? 1 : 0
  return {
    x: Math.random(),
    y: Math.random(),
    r: [0.9, 1.6, 2.8][depth] + Math.random() * [0.5, 0.6, 1][depth],
    sp: [13, 22, 34][depth] + Math.random() * 8,
    sway: [5, 10, 17][depth],
    ph: Math.random() * TAU,
    a: [0.34, 0.52, 0.5][depth]
  }
}

interface Scene {
  resize(w: number, h: number, dpr: number): void
  retheme(): void
  frame(dt: number, t: number): void
  /** Fades what page content covers: the garland (top) and the bottom scene. */
  cover(top: boolean, low: boolean, instant: boolean): void
  /** Distance from the bottom edge that the scene, moon included, reaches into. */
  reach(): number
}

// A theme that already has a moon in its sky (ThemeAmbient) gets no second one.
const themeHasMoon = (): boolean => document.documentElement.dataset.theme === 'midnight'

function createScene(top: HTMLCanvasElement, low: HTMLCanvasElement, front: HTMLCanvasElement): Scene | null {
  const topCtx = top.getContext('2d')
  const lowCtx = low.getContext('2d')
  const fg = front.getContext('2d')
  if (!topCtx || !lowCtx || !fg) return null
  let bg = lowCtx // the layer the scenery helpers are painting on
  let hasMoon = themeHasMoon()
  const shade = { top: 1, low: 1 }
  const aim = { top: 1, low: 1 }

  let W = 0
  let H = 0
  let now = 0
  let pal = readPalette()
  let dots = makeDots()
  const flakes = Array.from({ length: 140 }, (_, i) => makeFlake(i))
  const puffs: { age: number; max: number; drift: number }[] = []
  let nextPuff = 0
  let bulbs: { x: number; y: number; c: number }[] = []
  let lamps: { x: number; y: number; r: number }[] = []
  let chimney = { x: 0, y: 0, s: 0 }

  function makeDots() {
    return {
      flake: softDot(pal.flake, 0.45),
      smoke: softDot(pal.smoke, 0.1),
      warm: softDot('#ffbe5c', 0),
      bulbs: BULBS.map((c) => softDot(c, 0))
    }
  }

  const sceneHeight = (): number => Math.max(92, Math.min(172, H * 0.19))

  const sceneReach = (): number => Math.ceil(sceneHeight() * 1.28 + 64)

  // Smooth ridges built from two sines in absolute pixels: stable while resizing.
  const ridge = (layer: number, x: number): number => {
    const s = sceneHeight()
    const [lift, amp, len, ph] = [
      [0.66, 0.11, 150, 0.4],
      [0.45, 0.08, 118, 2.6],
      [0.22, 0.06, 176, 4.4]
    ][layer]
    return H - s * lift + s * amp * (Math.sin(x / len + ph) + 0.35 * Math.sin(x / (len * 0.41) + ph * 2))
  }

  const trace = (layer: number): void => {
    bg.moveTo(0, ridge(layer, 0))
    for (let x = 4; x < W + 4; x += 4) bg.lineTo(x, ridge(layer, x))
  }

  const hill = (layer: number): void => {
    const [top, bottom, crest] = pal.hills[layer]
    const s = sceneHeight()
    const fill = bg.createLinearGradient(0, H - s * [0.8, 0.55, 0.3][layer], 0, H)
    fill.addColorStop(0, top)
    fill.addColorStop(1, bottom)
    bg.beginPath()
    trace(layer)
    bg.lineTo(W, H)
    bg.lineTo(0, H)
    bg.closePath()
    bg.fillStyle = fill
    bg.fill()
    bg.beginPath()
    trace(layer)
    bg.strokeStyle = crest
    bg.lineWidth = 1.25
    bg.stroke()
  }

  // A fir: four drooping tiers, each with an uneven cap of snow on both sides.
  const fir = (x: number, ground: number, h: number, color: string, snow: string | null): void => {
    bg.fillStyle = pal.trunk
    bg.fillRect(x - h * 0.035, ground - h * 0.14, h * 0.07, h * 0.18)
    for (let i = 0; i < 4; i++) {
      const y = ground - h * (0.1 + i * 0.19)
      const half = h * (0.29 - i * 0.05)
      const th = h * (0.37 - i * 0.02)
      const top = y - th
      bg.beginPath()
      bg.moveTo(x, top)
      bg.quadraticCurveTo(x - half * 0.3, y - th * 0.3, x - half, y)
      bg.quadraticCurveTo(x - half * 0.45, y - th * 0.14, x, y - th * 0.04)
      bg.quadraticCurveTo(x + half * 0.45, y - th * 0.14, x + half, y)
      bg.quadraticCurveTo(x + half * 0.3, y - th * 0.3, x, top)
      bg.fillStyle = color
      bg.fill()
      if (!snow) continue
      bg.beginPath()
      bg.moveTo(x, top)
      bg.quadraticCurveTo(x - half * 0.3, y - th * 0.3, x - half * 0.86, y - th * 0.07)
      bg.quadraticCurveTo(x - half * 0.45, y - th * 0.28, x - half * 0.28, y - th * 0.22)
      bg.quadraticCurveTo(x - half * 0.1, y - th * 0.44, x + half * 0.16, y - th * 0.34)
      bg.quadraticCurveTo(x + half * 0.4, y - th * 0.2, x + half * 0.8, y - th * 0.1)
      bg.quadraticCurveTo(x + half * 0.28, y - th * 0.36, x, top)
      bg.fillStyle = snow
      bg.fill()
    }
  }

  const pane = (x: number, y: number, w: number, h: number, arch: boolean): void => {
    const light = bg.createLinearGradient(0, y, 0, y + h)
    light.addColorStop(0, '#ffe6a8')
    light.addColorStop(1, '#f5a945')
    bg.beginPath()
    if (arch) bg.arc(x, y + h / 2, w / 2, 0, TAU)
    else bg.roundRect(x - w / 2, y, w, h, 1.5)
    bg.fillStyle = light
    bg.fill()
    bg.strokeStyle = pal.wood
    bg.lineWidth = 1.4
    bg.stroke()
    bg.beginPath()
    bg.moveTo(x, y + (h - (arch ? w : h)) / 2)
    bg.lineTo(x, y + (h + (arch ? w : h)) / 2)
    bg.moveTo(x - w / 2, y + h / 2)
    bg.lineTo(x + w / 2, y + h / 2)
    bg.lineWidth = 1
    bg.stroke()
    lamps.push({ x, y: y + h / 2, r: w * 1.9 })
  }

  const chalet = (x: number, ground: number, w: number): void => {
    const wall = w * 0.5
    const eave = ground - wall
    const apex = eave - w * 0.42
    const half = w * 0.64
    const slope = (dx: number): number => apex + ((eave + w * 0.04 - apex) * Math.abs(dx)) / half

    // chimney first, so the roof covers its foot
    const cw = w * 0.13
    const cx = x + w * 0.22
    const ctop = slope(w * 0.22) - w * 0.26
    bg.fillStyle = pal.wall
    bg.fillRect(cx, ctop, cw, slope(w * 0.22 + cw) - ctop)
    bg.fillStyle = pal.roofSnow
    bg.beginPath()
    bg.roundRect(cx - 2, ctop - 3, cw + 4, 4.5, 2.5)
    bg.fill()
    chimney = { x: cx + cw / 2, y: ctop - 4, s: w }

    bg.fillStyle = pal.wall
    bg.beginPath()
    bg.moveTo(x - w / 2, ground + 8)
    bg.lineTo(x - w / 2, eave)
    bg.lineTo(x, apex + 3)
    bg.lineTo(x + w / 2, eave)
    bg.lineTo(x + w / 2, ground + 8)
    bg.closePath()
    bg.fill()
    bg.strokeStyle = pal.wallLine
    bg.lineWidth = 1
    bg.beginPath()
    for (let y = ground - 5; y > eave - 1; y -= 6) {
      bg.moveTo(x - w / 2, y)
      bg.lineTo(x + w / 2, y)
    }
    bg.stroke()

    // roof: a timber edge and a thick rounded blanket of snow, same on both sides
    const roof = (lift: number, width: number, color: string): void => {
      bg.beginPath()
      bg.moveTo(x - half, slope(half) - lift)
      bg.lineTo(x, apex - lift)
      bg.lineTo(x + half, slope(half) - lift)
      bg.strokeStyle = color
      bg.lineWidth = width
      bg.stroke()
    }
    bg.lineCap = 'round'
    bg.lineJoin = 'round'
    roof(0, w * 0.085, pal.wood)
    roof(w * 0.07, w * 0.1, pal.roofSnow)
    bg.lineCap = 'butt'
    bg.lineJoin = 'miter'

    const dw = w * 0.17
    bg.fillStyle = pal.wood
    bg.beginPath()
    bg.roundRect(x - dw / 2, ground - wall * 0.66, dw, wall * 0.66 + 8, [dw / 2, dw / 2, 0, 0])
    bg.fill()
    bg.strokeStyle = '#4f9a6c'
    bg.lineWidth = 2
    bg.beginPath()
    bg.arc(x, ground - wall * 0.4, dw * 0.24, 0, TAU)
    bg.stroke()
    pane(x - w * 0.29, ground - wall * 0.68, w * 0.2, w * 0.18, false)
    pane(x + w * 0.29, ground - wall * 0.68, w * 0.2, w * 0.18, false)
    pane(x, eave - w * 0.17, w * 0.14, w * 0.14, true)
  }

  // A slim crescent, low over the chalet and away from the page titles.
  const moon = (x: number, y: number, r: number): void => {
    bg.drawImage(softDot(pal.moonHalo, 0), x - r * 3.5, y - r * 3.5, r * 7, r * 7)
    bg.fillStyle = pal.moon
    bg.save()
    bg.translate(x, y)
    bg.rotate(-0.45)
    bg.beginPath()
    bg.arc(0, 0, r, -Math.PI / 2, Math.PI / 2)
    bg.ellipse(0, 0, r * 0.45, r, 0, Math.PI / 2, -Math.PI / 2, true)
    bg.fill()
    bg.restore()
  }

  const garland = (): void => {
    const edge = 12 // keeps the first and last bows whole
    const spans = Math.max(2, Math.round(W / 190))
    const span = (W - edge * 2) / spans
    const wireY = (u: number): number => 3 + 52 * u * (1 - u)
    bulbs = []
    bg.lineCap = 'round'
    for (let s = 0; s < spans; s++) {
      const x0 = edge + s * span
      bg.strokeStyle = pal.needle
      bg.lineWidth = 1
      bg.beginPath()
      for (let d = 3; d < span; d += 4) {
        const x = x0 + d
        const y = wireY(d / span)
        const len = 3.5 + ((d * 7) % 3)
        bg.moveTo(x, y)
        bg.lineTo(x - len * 0.7, y + (d % 8 < 4 ? len * 0.7 : -len * 0.6))
      }
      bg.stroke()
      bg.strokeStyle = pal.wire
      bg.lineWidth = 2.2
      bg.beginPath()
      bg.moveTo(x0, wireY(0))
      bg.quadraticCurveTo(x0 + span / 2, 29, x0 + span, wireY(1))
      bg.stroke()
      for (let k = 0; k < 4; k++) {
        const u = (k + 0.75) / 4.5
        const c = (s * 4 + k + (s % 2)) % BULBS.length
        const x = x0 + u * span
        const y = wireY(u)
        const tilt = Math.atan((52 * (1 - 2 * u)) / span) * 0.8
        bg.save()
        bg.translate(x, y)
        bg.rotate(tilt)
        bg.fillStyle = pal.wire
        bg.fillRect(-2, 0, 4, 4)
        bg.fillStyle = BULBS[c]
        bg.beginPath()
        bg.moveTo(-2, 4)
        bg.bezierCurveTo(-5, 8, -2.6, 11.5, 0, 13)
        bg.bezierCurveTo(2.6, 11.5, 5, 8, 2, 4)
        bg.fill()
        bg.fillStyle = 'rgba(255,255,255,0.65)'
        bg.fillRect(-1.8, 6, 1.2, 2.6)
        bg.restore()
        bulbs.push({ x: x - Math.sin(tilt) * 8, y: y + Math.cos(tilt) * 8, c })
      }
    }
    // a small red bow hides each attachment
    bg.fillStyle = pal.light ? '#d4525a' : '#b8434d'
    for (let s = 0; s <= spans; s++) {
      const x = edge + s * span
      bg.beginPath()
      bg.moveTo(x, 4)
      bg.bezierCurveTo(x - 11, -4, x - 11, 11, x, 5)
      bg.bezierCurveTo(x + 11, 11, x + 11, -4, x, 4)
      bg.moveTo(x - 1, 5)
      bg.lineTo(x - 6, 14)
      bg.lineTo(x - 2, 13)
      bg.lineTo(x, 6)
      bg.lineTo(x + 2, 13)
      bg.lineTo(x + 6, 14)
      bg.lineTo(x + 1, 5)
      bg.fill()
    }
    bg.lineCap = 'butt'
  }

  const paintScenery = (): void => {
    bg = lowCtx
    bg.clearRect(0, 0, W, H)
    lamps = []
    const s = sceneHeight()
    const size = Math.max(54, Math.min(88, s * 0.52))
    const home = W - Math.max(104, Math.min(230, W * 0.13))
    if (!hasMoon) moon(W - Math.max(46, W * 0.045), H - s * 1.28, Math.max(11, Math.min(17, s * 0.1)))
    hill(0)
    for (const [x, k] of [
      [W * 0.27, 0.2],
      [W * 0.27 + 15, 0.27],
      [W * 0.27 + 31, 0.17],
      [W * 0.58, 0.18],
      [W * 0.58 + 17, 0.24],
      [home - size * 1.9, 0.22]
    ])
      fir(x, ridge(0, x) + 4, s * k, pal.farFir, null)
    hill(1)
    for (const [x, k] of [
      [22, 0.54],
      [52, 0.38],
      [96, 0.27],
      [home - size * 1.15, 0.4],
      [home - size * 0.82, 0.29],
      [home + size * 0.98, 0.52],
      [home + size * 1.45, 0.36]
    ])
      fir(x, ridge(1, x) + 9, Math.max(30, s * k), pal.fir, pal.firSnow)
    const ground = ridge(1, home) + 7
    chalet(home, ground, size)
    hill(2)
    // warm light spilling from the windows onto the snow
    bg.save()
    bg.globalAlpha = pal.light ? 0.28 : 0.3
    bg.drawImage(dots.warm, home - size, ground - size * 0.16, size * 2, size * 0.56)
    bg.restore()
    bg = topCtx
    bg.clearRect(0, 0, W, GARLAND_H)
    garland()
  }

  const paintLive = (dt: number): void => {
    fg.clearRect(0, 0, W, H)
    const stamp = (img: HTMLCanvasElement, x: number, y: number, r: number, a: number): void => {
      fg.globalAlpha = a
      fg.drawImage(img, x - r, y - r, r * 2, r * 2)
    }

    const flicker = 0.8 + 0.2 * Math.sin(now * 2.9) * Math.sin(now * 1.3)
    for (const l of lamps) stamp(dots.warm, l.x, l.y, l.r, (pal.light ? 0.3 : 0.42) * flicker * shade.low)
    bulbs.forEach((b, i) => stamp(dots.bulbs[b.c], b.x, b.y, 12, ((pal.light ? 0.3 : 0.45) + 0.2 * Math.sin(now * 1.4 + i * 1.7)) * shade.top))

    nextPuff -= dt
    if (nextPuff <= 0) {
      nextPuff = 1.1 + Math.random() * 0.5
      puffs.push({ age: 0, max: 4.5 + Math.random(), drift: 0.5 + Math.random() * 0.5 })
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i]
      p.age += dt
      const k = p.age / p.max
      if (k >= 1) {
        puffs.splice(i, 1)
        continue
      }
      const x = chimney.x + k * k * chimney.s * 0.45 * p.drift + Math.sin(p.age * 1.7) * 2
      stamp(dots.smoke, x, chimney.y - k * chimney.s * 0.85, 3 + k * chimney.s * 0.16, 0.5 * Math.min(1, k * 5) * (1 - k) * shade.low)
    }

    const count = Math.max(34, Math.min(flakes.length, Math.round((W * H) / 11000)))
    for (let i = 0; i < count; i++) {
      const f = flakes[i]
      f.y = (f.y + (f.sp * dt) / H) % 1
      f.ph += dt * 0.7
      stamp(dots.flake, f.x * W + Math.sin(f.ph) * f.sway, f.y * (H + 12) - 6, f.r * 1.35, f.a * pal.snowAlpha)
    }
    fg.globalAlpha = 1
  }

  return {
    resize(w, h, dpr) {
      const scale = Math.min(dpr, 2)
      W = Math.max(2, w)
      H = Math.max(2, h)
      const lowH = Math.min(H, sceneReach())
      // the two strips keep page coordinates: the bottom one is shifted up by its offset
      for (const [canvas, ctx, height, offset] of [
        [top, topCtx, Math.min(H, GARLAND_H), 0],
        [low, lowCtx, lowH, H - lowH],
        [front, fg, H, 0]
      ] as const) {
        canvas.width = Math.round(W * scale)
        canvas.height = Math.round(height * scale)
        if (canvas !== front) canvas.style.height = `${height}px`
        ctx.setTransform(scale, 0, 0, scale, 0, -offset * scale)
      }
      // resizing wipes a canvas: repaint at once so nothing blinks or vanishes
      paintScenery()
      paintLive(0)
    },
    retheme() {
      const next = readPalette()
      const moonNow = themeHasMoon()
      if (next === pal && moonNow === hasMoon) return
      pal = next
      hasMoon = moonNow
      dots = makeDots()
      paintScenery()
      paintLive(0)
    },
    frame(dt, t) {
      now = t
      const ease = Math.min(1, dt * 7)
      shade.top += (aim.top - shade.top) * ease
      shade.low += (aim.low - shade.low) * ease
      paintLive(dt)
    },
    cover(coverTop, coverLow, instant) {
      aim.top = coverTop ? DIMMED : 1
      aim.low = coverLow ? DIMMED : 1
      top.style.opacity = String(aim.top)
      low.style.opacity = String(aim.low)
      if (!instant) return
      Object.assign(shade, aim)
      paintLive(0)
    },
    reach: () => sceneHeight() * 1.25
  }
}

function FestiveCanvas({ reduceMotion }: { reduceMotion: boolean }): ReactNode {
  const topRef = useRef<HTMLCanvasElement | null>(null)
  const lowRef = useRef<HTMLCanvasElement | null>(null)
  const frontRef = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const top = topRef.current
    const low = lowRef.current
    const front = frontRef.current
    if (!top || !low || !front) return
    let scene: Scene | null = null
    try {
      scene = createScene(top, low, front)
    } catch (err) {
      console.warn('[FestiveFX] renderer failed:', err)
    }
    if (!scene) return

    // the page scrolls in the <main> laid over this backdrop
    const main = front.closest('.fx-festive')?.parentElement?.querySelector<HTMLElement>(':scope > main')
    let covered = ''
    const measure = (): void => {
      const page = main?.firstElementChild
      if (!main || !page) return
      const box = front.getBoundingClientRect()
      const end = page.getBoundingClientRect().bottom - parseFloat(getComputedStyle(page).paddingBottom) - box.top
      const coverTop = main.scrollTop > 4
      const coverLow = end > box.height - scene.reach()
      const key = `${coverTop}${coverLow}`
      if (key === covered) return
      covered = key
      scene.cover(coverTop, coverLow, reduceMotion)
    }

    let size = ''
    const resize = (): void => {
      const w = front.clientWidth
      const h = front.clientHeight
      const dpr = window.devicePixelRatio || 1
      const key = `${w}x${h}@${dpr}`
      if (key === size || !w || !h) return
      size = key
      scene.resize(w, h, dpr)
      measure()
    }
    resize()
    // the box also changes without a window resize (sidebar collapse)
    const boxWatch = new ResizeObserver(resize)
    boxWatch.observe(front)
    window.addEventListener('resize', resize)
    // a new screen scale fires neither of those: watch the current one, then re-arm
    let density: MediaQueryList
    const onDensity = (): void => {
      resize()
      watchDensity()
    }
    const watchDensity = (): void => {
      density = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      density.addEventListener('change', onDensity, { once: true })
    }
    watchDensity()
    // each route mounts a new page block, and its height moves as data arrives
    const pageWatch = new ResizeObserver(measure)
    const watchPage = (): void => {
      pageWatch.disconnect()
      if (main?.firstElementChild) pageWatch.observe(main.firstElementChild)
      measure()
    }
    const routeWatch = new MutationObserver(watchPage)
    if (main) routeWatch.observe(main, { childList: true })
    watchPage()
    main?.addEventListener('scroll', measure, { passive: true })
    const themeWatch = new MutationObserver(() => scene.retheme())
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] })

    let raf = 0
    let last = performance.now()
    const start = last
    const loop = (): void => {
      raf = requestAnimationFrame(loop)
      const t = performance.now()
      if (t - last < FRAME_MS) return
      scene.frame(Math.min(0.05, (t - last) / 1000), (t - start) / 1000)
      last = t
    }
    const onVis = (): void => {
      cancelAnimationFrame(raf)
      if (!document.hidden && !reduceMotion) raf = requestAnimationFrame(loop)
    }
    onVis()
    document.addEventListener('visibilitychange', onVis)

    return () => {
      cancelAnimationFrame(raf)
      boxWatch.disconnect()
      themeWatch.disconnect()
      window.removeEventListener('resize', resize)
      density.removeEventListener('change', onDensity)
      pageWatch.disconnect()
      routeWatch.disconnect()
      main?.removeEventListener('scroll', measure)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [reduceMotion])

  return (
    <>
      <canvas ref={topRef} className={reduceMotion ? 'fx-garland' : 'fx-garland fx-fade'} />
      <canvas ref={lowRef} className={reduceMotion ? 'fx-scene' : 'fx-scene fx-fade'} />
      <canvas ref={frontRef} />
    </>
  )
}

export function FestiveFX(): ReactNode {
  const { settings } = useApp()
  const [, recheck] = useState(0)
  // In auto mode an app left open must notice the season starting or ending.
  useEffect(() => {
    if (settings.festive !== 'auto') return
    const id = window.setInterval(() => recheck((n) => n + 1), 10 * 60_000)
    return () => window.clearInterval(id)
  }, [settings.festive])
  // Leave the ultra-rare secret skins pristine: no festive overlay on top of them.
  if (settings.secretSkin !== 'none') return null
  if (!festiveActive(settings.festive)) return null
  return (
    <div className="fx-festive" aria-hidden>
      <FestiveCanvas reduceMotion={settings.reduceMotion} />
    </div>
  )
}
