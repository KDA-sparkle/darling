import { TAU, softDot, type Painter, type Stage } from './engine'
import { hill, holiday, landmark, oval, ridge, rnd, swags } from './art'

/*
 * Easter: a leafy vine with hanging eggs, a spring meadow with blossom trees,
 * flowers, painted eggs and a rabbit, falling petals and butterflies (fireflies
 * on dark themes).
 */

const DARK = {
  hills: [
    ['rgba(70,120,118,0.32)', 'rgba(32,62,66,0.16)', 'rgba(150,220,200,0.14)'],
    ['rgba(48,94,80,0.74)', 'rgba(22,46,44,0.62)', 'rgba(160,226,180,0.18)'],
    ['rgba(52,104,72,0.90)', 'rgba(18,40,34,0.86)', 'rgba(190,240,170,0.24)']
  ],
  trunk: '#6d5048',
  blossom: ['#c9739c', '#da8fb2', '#eab1ca'],
  fence: '#8d9bb4',
  leaf: '#5f9a6c',
  vine: '#4f7d5c',
  fur: '#cfc9d8',
  furShade: '#a49cb4',
  petal: '#e8a3c1',
  orb: 'rgba(232,236,214,0.80)',
  orbHalo: 'rgba(190,220,210,0.18)',
  dim: 0.9
}

const LIGHT: typeof DARK = {
  hills: [
    ['rgba(196,228,200,0.62)', 'rgba(216,238,218,0.28)', 'rgba(110,170,120,0.34)'],
    ['rgba(178,220,166,0.90)', 'rgba(208,234,196,0.75)', 'rgba(96,156,90,0.40)'],
    ['rgba(156,208,130,0.94)', 'rgba(188,224,164,0.94)', 'rgba(80,140,64,0.45)']
  ],
  trunk: '#9a7261',
  blossom: ['#f09ac0', '#f7b4d0', '#ffd5e5'],
  fence: '#ffffff',
  leaf: '#63a95c',
  vine: '#6a9a54',
  fur: '#ffffff',
  furShade: '#d9d2e2',
  petal: '#ee8fb6',
  orb: '#ffdc78',
  orbHalo: 'rgba(255,200,70,0.30)',
  dim: 1
}

type Palette = typeof DARK
type Ctx = CanvasRenderingContext2D

const SHELLS = [
  ['#8fb8f2', '#ffffff'],
  ['#f49ac1', '#fff1b8'],
  ['#f8cf5c', '#e8668f'],
  ['#9bd6a8', '#ffffff'],
  ['#c3a2ee', '#ffe08a'],
  ['#ff9f80', '#ffffff']
]

/** A painted egg standing on (x, ground), h tall. */
function egg(g: Ctx, x: number, ground: number, h: number, kind: number, tilt = 0): void {
  const [base, ink] = SHELLS[kind % SHELLS.length]
  const w = h * 0.38
  g.save()
  g.translate(x, ground)
  g.rotate(tilt)
  const shell = new Path2D()
  shell.moveTo(0, -h)
  shell.bezierCurveTo(w * 0.8, -h, w, -h * 0.62, w, -h * 0.4)
  shell.bezierCurveTo(w, -h * 0.13, w * 0.56, 0, 0, 0)
  shell.bezierCurveTo(-w * 0.56, 0, -w, -h * 0.13, -w, -h * 0.4)
  shell.bezierCurveTo(-w, -h * 0.62, -w * 0.8, -h, 0, -h)
  g.fillStyle = base
  g.fill(shell)
  g.clip(shell)
  g.strokeStyle = ink
  g.fillStyle = ink
  g.lineWidth = Math.max(1.4, h * 0.08)
  if (kind % 3 === 0) {
    for (const k of [0.3, 0.58]) {
      g.beginPath()
      for (let i = 0; i <= 8; i++) g.lineTo(-w + (i * w) / 4, -h * k + (i % 2 ? -h * 0.09 : 0))
      g.stroke()
    }
  } else if (kind % 3 === 1) {
    for (let i = 0; i < 9; i++) oval(g, ((i % 3) - 1) * w * 0.62 + (i > 2 && i < 6 ? w * 0.3 : 0), -h * (0.2 + Math.floor(i / 3) * 0.27), h * 0.055, h * 0.055, ink)
  } else {
    g.fillRect(-w, -h * 0.56, w * 2, h * 0.16)
    for (const k of [0.27, 0.72]) g.fillRect(-w, -h * k, w * 2, h * 0.045)
  }
  oval(g, -w * 0.42, -h * 0.68, w * 0.2, h * 0.13, 'rgba(255,255,255,0.45)', 0.5)
  g.restore()
}

function grass(g: Ctx, x: number, ground: number, h: number, color: string): void {
  g.strokeStyle = color
  g.lineWidth = 1.6
  g.lineCap = 'round'
  g.beginPath()
  for (let i = -3; i <= 3; i++) {
    g.moveTo(x + i * 3, ground + 3)
    g.quadraticCurveTo(x + i * 3.6, ground - h * 0.5, x + i * 5.4, ground - h * (1 - Math.abs(i) * 0.14))
  }
  g.stroke()
  g.lineCap = 'butt'
}

function bloom(g: Ctx, x: number, y: number, r: number, petals: string, heart: string): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU - Math.PI / 2
    oval(g, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.6, r * 0.48, petals, a)
  }
  oval(g, x, y, r * 0.38, r * 0.38, heart)
}

function tulip(g: Ctx, x: number, ground: number, h: number, color: string, leaf: string): void {
  g.strokeStyle = leaf
  g.lineWidth = 1.7
  g.beginPath()
  g.moveTo(x, ground + 4)
  g.lineTo(x, ground - h)
  g.stroke()
  oval(g, x + 4, ground - h * 0.3, 2, h * 0.26, leaf, 0.6)
  const y = ground - h
  g.fillStyle = color
  g.beginPath()
  g.moveTo(x - 5, y - 8)
  g.quadraticCurveTo(x - 6.5, y + 2, x, y + 2)
  g.quadraticCurveTo(x + 6.5, y + 2, x + 5, y - 8)
  g.lineTo(x + 2.4, y - 4)
  g.lineTo(x, y - 10)
  g.lineTo(x - 2.4, y - 4)
  g.fill()
}

function blossomTree(g: Ctx, pal: Palette, x: number, ground: number, h: number, seed: number): void {
  g.strokeStyle = pal.trunk
  g.lineCap = 'round'
  for (const [dx, dy, w] of [
    [0, 0.62, 0.09],
    [-0.22, 0.74, 0.045],
    [0.24, 0.7, 0.04]
  ]) {
    g.lineWidth = h * w
    g.beginPath()
    g.moveTo(x, ground + 5)
    g.quadraticCurveTo(x - h * 0.02, ground - h * 0.3, x + h * dx, ground - h * dy)
    g.stroke()
  }
  g.lineCap = 'butt'
  for (let i = 0; i < 46; i++) {
    const a = rnd(seed + i) * TAU
    const d = Math.sqrt(rnd(seed + i + 200))
    const r = h * (0.07 + rnd(seed + i + 400) * 0.055)
    oval(g, x + Math.cos(a) * d * h * 0.4, ground - h * 0.74 + Math.sin(a) * d * h * 0.24, r, r, pal.blossom[i % 3])
  }
  for (let i = 0; i < 14; i++)
    bloom(g, x + (rnd(seed + i + 600) - 0.5) * h * 0.72, ground - h * (0.56 + rnd(seed + i + 700) * 0.38), 3.4, '#fff4f9', '#f3b545')
}

/** A sitting rabbit facing left, u being about its body radius. */
function rabbit(g: Ctx, pal: Palette, x: number, ground: number, u: number): void {
  oval(g, x + u * 1.02, ground - u * 0.5, u * 0.3, u * 0.3, pal.furShade)
  oval(g, x + u * 0.22, ground - u * 0.74, u * 0.9, u * 0.78, pal.fur, -0.22)
  oval(g, x + u * 0.48, ground - u * 0.46, u * 0.55, u * 0.45, pal.furShade, -0.3)
  oval(g, x + u * 0.55, ground - u * 0.52, u * 0.5, u * 0.4, pal.fur, -0.3)
  oval(g, x + u * 0.12, ground - u * 0.08, u * 0.42, u * 0.15, pal.fur)
  oval(g, x - u * 0.5, ground - u * 0.1, u * 0.3, u * 0.13, pal.fur)
  for (const [dx, turn, color] of [
    [-0.3, 0.34, pal.furShade],
    [-0.62, -0.08, pal.fur]
  ] as const) {
    oval(g, x + u * dx, ground - u * 2.3, u * 0.19, u * 0.66, color, turn)
    oval(g, x + u * dx, ground - u * 2.3, u * 0.08, u * 0.46, '#f2aac4', turn)
  }
  oval(g, x - u * 0.55, ground - u * 1.42, u * 0.54, u * 0.5, pal.fur)
  oval(g, x - u * 0.76, ground - u * 1.5, u * 0.075, u * 0.09, '#33252f')
  oval(g, x - u * 1.06, ground - u * 1.34, u * 0.08, u * 0.065, '#e87ea3')
  oval(g, x - u * 0.68, ground - u * 1.24, u * 0.15, u * 0.09, 'rgba(242,150,180,0.45)')
}

export function easter(stage: Stage): Painter {
  return holiday(stage, 1.5, (v) => {
    const petals = Array.from({ length: 46 }, (_, i) => ({
      x: rnd(i + 2),
      y: rnd(i + 90),
      r: 2.4 + rnd(i + 150) * 2.6,
      sp: 14 + rnd(i + 210) * 18,
      ph: rnd(i + 270) * TAU
    }))

    return (light) => {
      const pal = light ? LIGHT : DARK
      const glow = softDot('#ffe58a', 0.05)

      return {
        scene(g) {
          const { W, H, s } = v
          const { x: home, size } = landmark(v)
          const sx = W - Math.max(52, W * 0.05)
          const sy = H - s * 1.3
          const r = Math.max(13, Math.min(20, s * 0.12))
          if (!(stage.moonTaken && !light)) {
            g.drawImage(softDot(pal.orbHalo, 0), sx - r * 3.4, sy - r * 3.4, r * 6.8, r * 6.8)
            oval(g, sx, sy, r, r, pal.orb)
          }
          hill(g, v, 0, pal.hills[0])
          for (const [i, x] of [W * 0.24, W * 0.265, W * 0.6].entries()) blossomTree(g, pal, x, ridge(v, 0, x), s * (i === 1 ? 0.2 : 0.3), i * 71)
          hill(g, v, 1, pal.hills[1])
          blossomTree(g, pal, 52, ridge(v, 1, 52), s * 0.98, 900)
          blossomTree(g, pal, home + size * 1.5, ridge(v, 1, home + size * 1.5), s * 0.66, 1300)

          // picket fence, ahead of the rabbit's left
          g.fillStyle = pal.fence
          const from = Math.max(W * 0.5, home - size * 4)
          const to = home - size * 1.4
          for (let x = from; x < to; x += 13) {
            const y = ridge(v, 1, x) + 12
            g.beginPath()
            g.roundRect(x, y - 24, 5.5, 26, [3, 3, 0, 0])
            g.fill()
            if (x + 13 < to) for (const k of [8, 17]) g.fillRect(x + 5, y - k, 9, 2.6)
          }
          hill(g, v, 2, pal.hills[2])

          const k = Math.max(0.75, s / 150)
          const u = size * 0.42
          const ground = ridge(v, 2, home) + 6
          rabbit(g, pal, home, ground, u)

          // flowers, denser at both ends than under the page
          for (let i = 0, x = 14; x < W; i++, x += 30 + rnd(i) * 34) {
            const edge = x < W * 0.2 || x > W * 0.72
            if ((!edge && i % 2) || Math.abs(x - home) < u * 2) continue
            const y = ridge(v, 2, x) + 6 + rnd(i + 30) * s * 0.07
            const color = ['#f27aa8', '#f8c945', '#b794ee', '#ff8d70', '#ffffff'][i % 5]
            if (i % 3 === 0) tulip(g, x, y, (13 + rnd(i + 60) * 10) * k, color, pal.leaf)
            else {
              grass(g, x, y, 9 * k, pal.leaf)
              bloom(g, x + 3, y - 10 * k, (3.6 + rnd(i + 90) * 1.8) * k, color, '#f3a93c')
            }
          }

          for (const [i, [x, h, tilt]] of [
            [106, 34, -0.14],
            [132, 26, 0.16],
            [156, 20, -0.08],
            [W * 0.36, 19, 0.2],
            [W * 0.36 + 20, 15, -0.2],
            [W * 0.66, 17, 0.1],
            [home - u * 3.1, 31, 0.1],
            [home - u * 2.25, 23, -0.18],
            [home + u * 1.9, 27, 0.12]
          ].entries()) {
            const y = ridge(v, 2, x) + 9
            egg(g, x, y, h * k, i, tilt)
            grass(g, x, y + 1, 9 * k, pal.leaf)
          }
        },

        garland(g) {
          swags(
            g,
            v.W,
            pal.vine,
            ({ x, y, i }) => {
              if (i % 2) return bloom(g, x, y + 4, 6.5, pal.blossom[i % 4 === 1 ? 0 : 2], '#f6c350')
              g.strokeStyle = pal.vine
              g.lineWidth = 1
              g.beginPath()
              g.moveTo(x, y)
              g.lineTo(x, y + 4)
              g.stroke()
              egg(g, x, y + 20, 17, i / 2)
            },
            (x, y, d) => oval(g, x, y + (d % 18 < 9 ? 3 : -2.6), 4.2, 1.9, pal.leaf, d % 18 < 9 ? 0.7 : -0.7)
          )
        },

        live(g, dt, shade) {
          const { W, H, s, now } = v
          g.fillStyle = pal.petal
          const count = Math.max(20, Math.min(petals.length, Math.round((W * H) / 30000)))
          for (let i = 0; i < count; i++) {
            const p = petals[i]
            p.y = (p.y + (p.sp * dt) / H) % 1
            p.ph += dt * 1.1
            const x = p.x * W + Math.sin(p.ph * 0.7) * 16
            const y = p.y * (H + 12) - 6
            g.globalAlpha = 0.55 * pal.dim
            g.beginPath()
            g.ellipse(x, y, p.r * 1.3, p.r * 0.75 * (0.35 + 0.65 * Math.abs(Math.cos(p.ph))), p.ph, 0, TAU)
            g.fill()
          }
          if (!light) {
            for (let i = 0; i < 18; i++) {
              const x = rnd(i + 5) * W + Math.sin(now * 0.4 + i) * 22
              const y = H - s * (0.25 + rnd(i + 45) * 0.9) + Math.cos(now * 0.55 + i * 2) * 10
              g.globalAlpha = (0.25 + 0.55 * Math.max(0, Math.sin(now * 1.1 + i * 1.7))) * shade.low
              g.drawImage(glow, x - 5, y - 5, 10, 10)
            }
            return
          }
          for (const [i, [at, lift, color]] of (
            [
              [0.12, 1.15, '#f6a53c'],
              [0.66, 0.85, '#8f9cf0'],
              [0.83, 1.2, '#f27aa8']
            ] as const
          ).entries()) {
            const x = W * at + Math.sin(now * 0.35 + i * 2) * 60
            const y = H - s * lift + Math.sin(now * 0.9 + i) * 16
            const open = 0.35 + 0.65 * Math.abs(Math.sin(now * 6 + i))
            g.globalAlpha = 0.9 * shade.low
            for (const side of [-1, 1]) {
              oval(g, x + side * 5.5 * open, y - 3, 5.5 * open, 4.6, color, side * -0.5)
              oval(g, x + side * 4 * open, y + 3.5, 3.6 * open, 3.2, color, side * 0.5)
            }
            oval(g, x, y, 1.1, 5, '#5b4650')
          }
        }
      }
    }
  })
}
