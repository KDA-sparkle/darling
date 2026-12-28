import { TAU, softDot, type Painter, type Stage } from './engine'
import { hill, holiday, landmark, oval, ridge, rnd, swags } from './art'

/*
 * Halloween: a garland of little lanterns and paper bats, a crooked house among
 * bare trees, carved pumpkins, drifting mist and a few bats.
 */

const DARK = {
  hills: [
    ['rgba(84,62,128,0.34)', 'rgba(46,32,78,0.16)', 'rgba(180,150,240,0.14)'],
    ['rgba(60,42,94,0.78)', 'rgba(30,20,50,0.66)', 'rgba(190,150,240,0.20)'],
    ['rgba(44,30,66,0.92)', 'rgba(18,12,30,0.88)', 'rgba(255,160,90,0.22)']
  ],
  farTree: '#3b2c5c',
  tree: '#6a5288',
  wall: '#3a2c55',
  roof: '#5b417f',
  trim: '#8a6ab4',
  stone: '#6b6288',
  iron: '#7a679a',
  wire: '#6a5690',
  bat: '#a488d0',
  mist: '#b9a8e0',
  mistAlpha: 0.13,
  moon: '#ffc77a',
  moonHalo: 'rgba(255,160,70,0.28)'
}

const LIGHT: typeof DARK = {
  hills: [
    ['rgba(206,190,236,0.60)', 'rgba(224,214,244,0.28)', 'rgba(150,120,200,0.35)'],
    ['rgba(190,168,224,0.85)', 'rgba(218,204,240,0.70)', 'rgba(130,96,180,0.40)'],
    ['rgba(160,134,198,0.90)', 'rgba(196,176,226,0.92)', 'rgba(214,120,50,0.45)']
  ],
  farTree: '#b3a0d4',
  tree: '#63497f',
  wall: '#7d649f',
  roof: '#543c78',
  trim: '#4a3468',
  stone: '#8f86a8',
  iron: '#5c4a78',
  wire: '#6e588c',
  bat: '#4b3470',
  mist: '#9d8cc4',
  mistAlpha: 0.16,
  moon: '#f6b453',
  moonHalo: 'rgba(240,150,50,0.22)'
}

type Palette = typeof DARK
type Ctx = CanvasRenderingContext2D
type Glow = { x: number; y: number; r: number }

function branch(g: Ctx, x: number, y: number, angle: number, len: number, width: number, depth: number, seed: number): void {
  const bend = (rnd(seed) - 0.5) * 0.7
  const mx = x + Math.cos(angle + bend) * len * 0.55
  const my = y + Math.sin(angle + bend) * len * 0.55
  const ex = x + Math.cos(angle) * len
  const ey = y + Math.sin(angle) * len
  g.lineWidth = width
  g.beginPath()
  g.moveTo(x, y)
  g.quadraticCurveTo(mx, my, ex, ey)
  g.stroke()
  if (!depth) return
  for (const side of [-1, 1]) {
    const turn = side * (0.38 + rnd(seed + side * 3 + 7) * 0.45)
    branch(g, ex, ey, angle + turn, len * (0.62 + rnd(seed * 2 + side) * 0.16), width * 0.62, depth - 1, seed * 3 + side + 2)
  }
}

function tree(g: Ctx, x: number, ground: number, h: number, color: string, seed: number): void {
  g.strokeStyle = color
  g.lineCap = 'round'
  branch(g, x, ground + 4, -Math.PI / 2 + (rnd(seed) - 0.5) * 0.25, h * 0.4, h * 0.1, 4, seed)
  g.lineCap = 'butt'
}

function pumpkin(g: Ctx, x: number, ground: number, r: number, face: boolean): void {
  const y = ground - r * 0.72
  g.strokeStyle = '#5f8a4a'
  g.lineWidth = Math.max(1.5, r * 0.2)
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(x, y - r * 0.6)
  g.quadraticCurveTo(x, y - r * 1.05, x + r * 0.34, y - r * 1.12)
  g.stroke()
  g.lineCap = 'butt'
  for (const [dx, rx, color] of [
    [-0.52, 0.52, '#d8631f'],
    [0.52, 0.52, '#d8631f'],
    [-0.26, 0.56, '#ee7a26'],
    [0.26, 0.56, '#ee7a26'],
    [0, 0.48, '#f98d32']
  ] as const)
    oval(g, x + dx * r, y, rx * r, r * 0.76, color)
  if (!face) return
  g.fillStyle = '#ffe08a'
  for (const side of [-1, 1]) {
    g.beginPath()
    g.moveTo(x + side * r * 0.62, y - r * 0.04)
    g.lineTo(x + side * r * 0.36, y - r * 0.38)
    g.lineTo(x + side * r * 0.14, y - r * 0.04)
    g.fill()
  }
  g.beginPath()
  g.moveTo(x, y - r * 0.02)
  g.lineTo(x + r * 0.11, y + r * 0.16)
  g.lineTo(x - r * 0.11, y + r * 0.16)
  g.fill()
  g.beginPath()
  g.moveTo(x - r * 0.66, y + r * 0.22)
  for (const [dx, dy] of [
    [-0.34, 0.34],
    [-0.18, 0.24],
    [0, 0.38],
    [0.18, 0.24],
    [0.34, 0.34],
    [0.66, 0.22],
    [0.38, 0.54],
    [0.14, 0.46],
    [-0.02, 0.62],
    [-0.2, 0.46],
    [-0.42, 0.54]
  ])
    g.lineTo(x + dx * r, y + dy * r)
  g.fill()
}

/** A bat seen from the front; flap goes from -1 (wings down) to 1 (up). */
function bat(g: Ctx, x: number, y: number, r: number, flap: number): void {
  const tip = y - flap * r * 0.55
  g.beginPath()
  g.moveTo(x, y - r * 0.12)
  for (const side of [-1, 1]) {
    g.moveTo(x, y - r * 0.16)
    g.quadraticCurveTo(x + side * r * 0.55, y - r * 0.55 - flap * r * 0.3, x + side * r * 1.35, tip)
    g.quadraticCurveTo(x + side * r * 0.98, tip + r * 0.12, x + side * r * 0.9, tip + r * 0.42)
    g.quadraticCurveTo(x + side * r * 0.66, y + r * 0.04, x + side * r * 0.48, y + r * 0.3)
    g.quadraticCurveTo(x + side * r * 0.3, y + r * 0.08, x, y + r * 0.28)
  }
  g.fill()
  g.beginPath()
  g.ellipse(x, y, r * 0.2, r * 0.32, 0, 0, TAU)
  for (const side of [-1, 1]) {
    g.moveTo(x + side * r * 0.2, y - r * 0.18)
    g.lineTo(x + side * r * 0.17, y - r * 0.56)
    g.lineTo(x + side * r * 0.02, y - r * 0.28)
  }
  g.fill()
}

function house(g: Ctx, pal: Palette, x: number, ground: number, w: number, lamps: Glow[]): void {
  const poly = (color: string, points: number[]): void => {
    g.beginPath()
    g.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
    g.closePath()
    g.fillStyle = color
    g.fill()
  }
  const window = (wx: number, wy: number, ww: number, wh: number, color = '#ffb347'): void => {
    g.fillStyle = color
    g.beginPath()
    g.roundRect(wx - ww / 2, wy, ww, wh, [ww / 2, ww / 2, 1, 1])
    g.fill()
    g.strokeStyle = pal.wall
    g.lineWidth = 1.3
    g.beginPath()
    g.moveTo(wx, wy)
    g.lineTo(wx, wy + wh)
    g.moveTo(wx - ww / 2, wy + wh * 0.55)
    g.lineTo(wx + ww / 2, wy + wh * 0.55)
    g.stroke()
    lamps.push({ x: wx, y: wy + wh / 2, r: ww * 1.8 })
  }
  // leaning tower, then the main body in front of it
  poly(pal.wall, [x + w * 0.2, ground + 8, x + w * 0.25, ground - w * 1.02, x + w * 0.62, ground - w, x + w * 0.62, ground + 8])
  poly(pal.roof, [x + w * 0.14, ground - w, x + w * 0.5, ground - w * 1.62, x + w * 0.72, ground - w * 0.97])
  poly(pal.wall, [x - w * 0.52, ground + 8, x - w * 0.5, ground - w * 0.62, x + w * 0.3, ground - w * 0.64, x + w * 0.3, ground + 8])
  poly(pal.wall, [x + w * 0.08, ground - w * 0.66, x + w * 0.1, ground - w * 0.9, x + w * 0.18, ground - w * 0.9, x + w * 0.18, ground - w * 0.66])
  poly(pal.roof, [x - w * 0.64, ground - w * 0.58, x - w * 0.14, ground - w * 1.18, x + w * 0.38, ground - w * 0.6, x + w * 0.24, ground - w * 0.66, x - w * 0.12, ground - w * 1.04, x - w * 0.5, ground - w * 0.62])
  poly(pal.roof, [x - w * 0.52, ground - w * 0.61, x - w * 0.13, ground - w * 1.08, x + w * 0.3, ground - w * 0.63])
  g.strokeStyle = pal.trim
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(x - w * 0.54, ground - w * 0.6)
  g.lineTo(x + w * 0.32, ground - w * 0.62)
  g.moveTo(x + w * 0.5, ground - w * 1.62)
  g.lineTo(x + w * 0.53, ground - w * 1.76)
  g.stroke()
  window(x - w * 0.32, ground - w * 0.46, w * 0.16, w * 0.22)
  window(x + w * 0.1, ground - w * 0.46, w * 0.16, w * 0.22)
  window(x + w * 0.44, ground - w * 0.82, w * 0.14, w * 0.2)
  window(x - w * 0.12, ground - w * 0.88, w * 0.13, w * 0.15, '#b9e86a')
  g.fillStyle = pal.roof
  g.beginPath()
  g.roundRect(x - w * 0.19, ground - w * 0.34, w * 0.17, w * 0.34 + 8, [w * 0.09, w * 0.09, 0, 0])
  g.fill()
}

export function halloween(stage: Stage): Painter {
  return holiday(stage, 1.5, (v) => {
    const mist = Array.from({ length: 11 }, (_, i) => ({ x: rnd(i + 1), y: rnd(i + 40), w: 220 + rnd(i + 80) * 240, sp: 5 + rnd(i + 90) * 9 }))
    const bats = Array.from({ length: 9 }, (_, i) => ({
      x: (i + rnd(i + 3) * 0.7) / 9,
      y: rnd(i + 21),
      r: 7 + rnd(i + 33) * 5,
      sp: (14 + rnd(i + 55) * 20) * (i % 3 === 0 ? -1 : 1),
      high: i % 3 === 2
    }))

    return (light) => {
      const pal = light ? LIGHT : DARK
      const warm = softDot('#ff9a2e', 0)
      const fog = softDot(pal.mist, 0)
      let lamps: Glow[] = []

      return {
        scene(g) {
          lamps = []
          const { W, H, s } = v
          const { x: home, size } = landmark(v)
          if (!stage.moonTaken) {
            const mx = W - Math.max(48, W * 0.045)
            const my = H - s * 1.3
            const r = Math.max(14, Math.min(22, s * 0.13))
            g.drawImage(softDot(pal.moonHalo, 0), mx - r * 3.4, my - r * 3.4, r * 6.8, r * 6.8)
            oval(g, mx, my, r, r, pal.moon)
            for (const [dx, dy, k] of [
              [-0.34, -0.2, 0.22],
              [0.28, 0.3, 0.17],
              [0.3, -0.36, 0.11]
            ])
              oval(g, mx + dx * r, my + dy * r, k * r, k * r, 'rgba(190,100,30,0.28)')
          }
          hill(g, v, 0, pal.hills[0])
          for (const [i, [x, k]] of [
            [W * 0.24, 0.34],
            [W * 0.29, 0.24],
            [W * 0.6, 0.3],
            [home - size * 2.1, 0.38]
          ].entries())
            tree(g, x, ridge(v, 0, x), s * k, pal.farTree, i + 11)
          hill(g, v, 1, pal.hills[1])
          tree(g, 30, ridge(v, 1, 30), s * 1.02, pal.tree, 4)
          tree(g, 150, ridge(v, 1, 150), s * 0.5, pal.tree, 8)
          tree(g, home + size * 1.85, ridge(v, 1, home + size * 1.85), s * 0.7, pal.tree, 6)
          house(g, pal, home, ridge(v, 1, home) + 9, size * 1.2, lamps)
          hill(g, v, 2, pal.hills[2])

          // tombstones and a short iron fence
          for (const [x, w, lean] of [
            [W * 0.2, 15, -0.12],
            [W * 0.2 + 25, 11, 0.14],
            [W * 0.31, 13, 0.08]
          ]) {
            g.save()
            g.translate(x, ridge(v, 2, x) + 5)
            g.rotate(lean)
            g.fillStyle = pal.stone
            g.beginPath()
            g.roundRect(-w / 2, -w * 1.5, w, w * 1.5 + 4, [w / 2, w / 2, 0, 0])
            g.fill()
            g.fillStyle = pal.wall
            g.fillRect(-1, -w * 1.2, 2, w * 0.66)
            g.fillRect(-w * 0.25, -w * 1.02, w * 0.5, 2)
            g.restore()
          }
          g.strokeStyle = pal.iron
          g.lineWidth = 1.5
          g.beginPath()
          const from = Math.max(W * 0.46, home - size * 4.2)
          const to = home - size * 1.5
          for (let x = from; x < to; x += 11) {
            const y = ridge(v, 2, x) + 4
            g.moveTo(x, y)
            g.lineTo(x, y - 17)
            g.moveTo(x - 2.5, y - 16)
            g.lineTo(x, y - 20.5)
            g.lineTo(x + 2.5, y - 16)
            if (x + 11 < to) {
              g.moveTo(x, y - 11)
              g.lineTo(x + 11, ridge(v, 2, x + 11) - 7)
            }
          }
          g.stroke()

          const k = Math.max(0.75, s / 150)
          for (const [x, r, face] of [
            [58, 21, true],
            [96, 13, true],
            [119, 9, false],
            [W * 0.37, 9, true],
            [W * 0.37 + 17, 6, false],
            [home - size * 1.05, 15, true],
            [home - size * 0.72, 9, false],
            [home + size * 0.92, 18, true]
          ] as const) {
            const ground = ridge(v, 2, x) + 9
            pumpkin(g, x, ground, r * k, face)
            if (face) lamps.push({ x, y: ground - r * k * 0.6, r: r * k * 2.3 })
          }
        },

        garland(g) {
          swags(g, v.W, pal.wire, ({ x, y, i }) => {
            g.strokeStyle = pal.wire
            g.lineWidth = 1
            g.beginPath()
            g.moveTo(x, y)
            g.lineTo(x, y + 5)
            g.stroke()
            if (i % 2 === 0) pumpkin(g, x, y + 19, 9, true)
            else {
              g.fillStyle = pal.bat
              bat(g, x, y + 11, 8.5, 0.25)
            }
          })
        },

        live(g, _dt, shade) {
          const { W, H, s, now } = v
          const flicker = 0.82 + 0.18 * Math.sin(now * 3.1) * Math.sin(now * 1.7)
          for (const l of lamps) {
            g.globalAlpha = (light ? 0.24 : 0.36) * flicker * shade.low
            g.drawImage(warm, l.x - l.r, l.y - l.r, l.r * 2, l.r * 2)
          }
          g.globalAlpha = pal.mistAlpha * shade.low
          for (const m of mist) {
            const x = ((m.x * (W + m.w) + now * m.sp) % (W + m.w)) - m.w / 2
            const y = H - s * (0.04 + m.y * 0.3) + Math.sin(now * 0.3 + m.x * 9) * 4
            g.drawImage(fog, x - m.w / 2, y - 20, m.w, 40)
          }
          g.fillStyle = pal.bat
          for (const [i, b] of bats.entries()) {
            const x = ((((b.x * (W + 80) + now * b.sp) % (W + 80)) + W + 80) % (W + 80)) - 40
            const y = (b.high ? H * (0.1 + b.y * 0.3) : H - s * (1.05 + b.y * 0.85)) + Math.sin(now * 1.3 + i * 2) * 10
            g.globalAlpha = b.high ? 0.3 : 0.8 * shade.low
            bat(g, x, y, b.high ? b.r * 0.8 : b.r, Math.sin(now * 7 + i * 1.9))
          }
          for (const { x, y, i } of garlandGlows(W)) {
            g.globalAlpha = (light ? 0.22 : 0.34) * (0.8 + 0.2 * Math.sin(now * 1.6 + i)) * shade.top
            g.drawImage(warm, x - 14, y - 2, 28, 28)
          }
        }
      }
    }
  })
}

/** Where the garland lanterns hang, for their glow. */
function garlandGlows(width: number): { x: number; y: number; i: number }[] {
  const edge = 12
  const spans = Math.max(2, Math.round(width / 190))
  const span = (width - edge * 2) / spans
  const glows: { x: number; y: number; i: number }[] = []
  for (let n = 0; n < spans; n++)
    for (const k of [0, 2]) {
      const u = (k + 0.75) / 4.5
      glows.push({ x: edge + (n + u) * span, y: 3 + 52 * u * (1 - u), i: n * 4 + k })
    }
  return glows
}
