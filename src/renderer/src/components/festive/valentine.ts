import { TAU, softDot, type Painter, type Stage } from './engine'
import { heart, hill, holiday, landmark, oval, ridge, rnd, swags } from './art'

/*
 * Valentine's Day: a ribbon garland of hearts and roses, rosy hills with heart
 * trees, rose bushes, a bench under a lamp with two birds, and hearts rising.
 */

const DARK = {
  hills: [
    ['rgba(150,70,120,0.30)', 'rgba(80,34,70,0.14)', 'rgba(255,160,200,0.14)'],
    ['rgba(108,46,86,0.74)', 'rgba(52,22,46,0.62)', 'rgba(255,160,196,0.20)'],
    ['rgba(96,38,70,0.90)', 'rgba(36,14,30,0.86)', 'rgba(255,170,196,0.26)']
  ],
  trunk: '#6c4252',
  leaves: ['#d04a72', '#e66d92', '#b83862'],
  leaf: '#4d8264',
  wood: '#8a5a62',
  iron: '#9b84a4',
  wire: '#a44a6c',
  bird: ['#e9b6c8', '#b9a3d6'],
  floating: ['#ff6f96', '#ff9ab8', '#e8486f'],
  orb: 'rgba(255,214,226,0.80)',
  orbHalo: 'rgba(255,130,180,0.20)'
}

const LIGHT: typeof DARK = {
  hills: [
    ['rgba(248,200,220,0.62)', 'rgba(250,220,232,0.28)', 'rgba(224,110,156,0.30)'],
    ['rgba(244,182,208,0.88)', 'rgba(248,208,226,0.74)', 'rgba(214,90,140,0.36)'],
    ['rgba(238,162,194,0.90)', 'rgba(246,196,218,0.92)', 'rgba(196,66,120,0.42)']
  ],
  trunk: '#8e5a66',
  leaves: ['#e8507e', '#f57ba0', '#d13b68'],
  leaf: '#4f9368',
  wood: '#a86a72',
  iron: '#7a5c82',
  wire: '#c25078',
  bird: ['#f49bbb', '#b99ce4'],
  floating: ['#e8436f', '#f4719a', '#d13b68'],
  orb: '#ff9fbb',
  orbHalo: 'rgba(240,110,160,0.22)'
}

type Palette = typeof DARK
type Ctx = CanvasRenderingContext2D

function rose(g: Ctx, x: number, y: number, r: number): void {
  oval(g, x, y, r, r * 0.92, '#c42d55')
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU
    oval(g, x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.42, r * 0.52, r * 0.46, i % 2 ? '#dd3f66' : '#d0355d', a)
  }
  g.strokeStyle = '#8f1c40'
  g.lineWidth = Math.max(0.8, r * 0.13)
  g.beginPath()
  for (let i = 0; i <= 26; i++) {
    const a = i * 0.5
    const d = r * 0.62 * (i / 26)
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9)
  }
  g.stroke()
}

/** A clump of roses on stems with leaves. */
function bush(g: Ctx, pal: Palette, x: number, ground: number, h: number, count: number, seed: number): void {
  const heads = Array.from({ length: count }, (_, i) => ({
    x: x + ((i + 0.5) / count - 0.5) * h * 1.3 + (rnd(seed + i) - 0.5) * 8,
    y: ground - h * (0.45 + rnd(seed + i + 9) * 0.55),
    r: h * (0.14 + rnd(seed + i + 18) * 0.05)
  }))
  g.strokeStyle = pal.leaf
  g.lineWidth = 1.6
  for (const head of heads) {
    g.beginPath()
    g.moveTo(x + (head.x - x) * 0.3, ground + 5)
    g.quadraticCurveTo(x + (head.x - x) * 0.4, head.y + h * 0.2, head.x, head.y)
    g.stroke()
  }
  for (let i = 0; i < count * 4; i++)
    oval(g, x + (rnd(seed + i + 40) - 0.5) * h * 1.25, ground - rnd(seed + i + 80) * h * 0.45, h * 0.11, h * 0.055, pal.leaf, rnd(seed + i + 120) * 3)
  for (const head of heads) rose(g, head.x, head.y, head.r)
}

/** A trunk whose crown of small hearts is itself heart shaped. */
function heartTree(g: Ctx, pal: Palette, x: number, ground: number, h: number, seed: number): void {
  const cy = ground - h * 0.66
  const R = h * 0.34
  g.strokeStyle = pal.trunk
  g.lineCap = 'round'
  for (const [dx, dy, w] of [
    [0, 0.62, 0.085],
    [-0.16, 0.66, 0.035],
    [0.17, 0.68, 0.035]
  ]) {
    g.lineWidth = h * w
    g.beginPath()
    g.moveTo(x, ground + 5)
    g.quadraticCurveTo(x + h * 0.03, ground - h * 0.25, x + h * dx, ground - h * dy)
    g.stroke()
  }
  g.lineCap = 'butt'
  const count = Math.round(30 + h * 0.5)
  for (let i = 0; i < count; i++) {
    // a point inside the heart curve
    const t = rnd(seed + i) * TAU
    const d = Math.sqrt(rnd(seed + i + 300))
    const px = 16 * Math.pow(Math.sin(t), 3)
    const py = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
    g.fillStyle = pal.leaves[i % 3]
    heart(g, x + (px / 16) * R * d, cy - (py / 16) * R * d, h * (0.035 + rnd(seed + i + 600) * 0.028))
  }
}

export function valentine(stage: Stage): Painter {
  return holiday(stage, 1.5, (v) => {
    const hearts = Array.from({ length: 30 }, (_, i) => ({
      x: rnd(i + 4),
      y: rnd(i + 44),
      r: 3.2 + rnd(i + 84) * 4.6,
      sp: 10 + rnd(i + 124) * 16,
      ph: rnd(i + 164) * TAU,
      c: i % 3
    }))

    return (light) => {
      const pal = light ? LIGHT : DARK
      const glow = softDot('#ffc27a', 0)
      const rosy = softDot('#ff7fae', 0)
      let lamp = { x: 0, y: 0 }

      return {
        scene(g) {
          const { W, H, s } = v
          const { x: home, size } = landmark(v)
          const mx = W - Math.max(52, W * 0.05)
          const my = H - s * 1.32
          if (!stage.moonTaken) {
            const r = Math.max(13, Math.min(19, s * 0.11))
            g.drawImage(softDot(pal.orbHalo, 0), mx - r * 3.6, my - r * 3.6, r * 7.2, r * 7.2)
            g.fillStyle = pal.orb
            heart(g, mx, my, r)
          }
          hill(g, v, 0, pal.hills[0])
          for (const [i, x] of [W * 0.25, W * 0.275, W * 0.6].entries())
            heartTree(g, pal, x, ridge(v, 0, x) + 4, s * (i === 1 ? 0.22 : 0.32), i * 50)
          hill(g, v, 1, pal.hills[1])
          heartTree(g, pal, 56, ridge(v, 1, 56), s * 1.08, 700)
          heartTree(g, pal, home + size * 1.55, ridge(v, 1, home + size * 1.55), s * 0.74, 1100)
          hill(g, v, 2, pal.hills[2])

          // lamp post
          const lx = home - size * 0.98
          const foot = ridge(v, 2, lx) + 6
          const tall = s * 0.82
          g.strokeStyle = pal.iron
          g.lineWidth = 3
          g.beginPath()
          g.moveTo(lx, foot)
          g.lineTo(lx, foot - tall)
          g.stroke()
          lamp = { x: lx, y: foot - tall - 7 }
          g.fillStyle = '#ffe2a8'
          g.beginPath()
          g.roundRect(lx - 6, lamp.y - 6, 12, 14, 4)
          g.fill()
          g.fillStyle = pal.iron
          g.fillRect(lx - 8, lamp.y - 9, 16, 3.5)
          g.fillRect(lx - 4, lamp.y + 8, 8, 3)

          // bench, with two birds sitting close on its back
          const bw = size * 1.25
          const ground = ridge(v, 2, home) + 8
          const seat = ground - size * 0.26
          const back = ground - size * 0.6
          g.fillStyle = pal.iron
          for (const dx of [-0.42, 0.42]) {
            g.fillRect(home + dx * bw - 1.5, back, 3, ground - back)
          }
          g.fillStyle = pal.wood
          for (const [y, h] of [
            [back, 5],
            [back + 9, 5],
            [seat, 6.5]
          ]) {
            g.beginPath()
            g.roundRect(home - bw / 2, y, bw, h, 2.5)
            g.fill()
          }
          const u = size * 0.12
          for (const [side, color] of [
            [-1, pal.bird[0]],
            [1, pal.bird[1]]
          ] as const) {
            const x = home + side * u * 1.15
            oval(g, x + side * u * 0.9, back - u * 0.7, u * 0.8, u * 0.3, color, side * 0.45)
            oval(g, x, back - u * 0.95, u, u * 0.9, color)
            oval(g, x - side * u * 0.4, back - u * 2, u * 0.7, u * 0.68, color)
            oval(g, x - side * u * 0.62, back - u * 2.12, u * 0.11, u * 0.11, '#33202c')
            g.fillStyle = '#f2a33c'
            g.beginPath()
            g.moveTo(x - side * u * 1.02, back - u * 2.14)
            g.lineTo(x - side * u * 1.5, back - u * 1.9)
            g.lineTo(x - side * u * 1.0, back - u * 1.74)
            g.fill()
          }
          g.fillStyle = pal.floating[0]
          heart(g, home, back - u * 3.7, u * 0.75)

          const k = Math.max(0.75, s / 150)
          for (const [i, [x, h, n]] of [
            [120, 44, 5],
            [185, 24, 3],
            [W * 0.37, 22, 3],
            [W * 0.69, 20, 2],
            [home + size * 0.95, 38, 4]
          ].entries())
            bush(g, pal, x, ridge(v, 2, x) + 8, h * k, n, i * 33)
          g.fillStyle = pal.leaves[1]
          for (let i = 0; i < W / 55; i++) {
            const x = rnd(i + 400) * W
            heart(g, x, ridge(v, 2, x) + 8 + rnd(i + 500) * s * 0.1, 2.4)
          }
        },

        garland(g) {
          swags(g, v.W, pal.wire, ({ x, y, i }) => {
            if (i % 4 === 2) {
              oval(g, x - 7, y + 4, 5, 2.4, pal.leaf, 0.5)
              oval(g, x + 7, y + 4, 5, 2.4, pal.leaf, -0.5)
              rose(g, x, y + 5, 7)
              return
            }
            const r = i % 2 ? 5.5 : 7.5
            const drop = i % 2 ? 9 : 7
            g.strokeStyle = pal.wire
            g.lineWidth = 1
            g.beginPath()
            g.moveTo(x, y)
            g.lineTo(x, y + drop)
            g.stroke()
            g.fillStyle = pal.leaves[i % 3]
            heart(g, x, y + drop + r * 0.6, r)
            oval(g, x - r * 0.45, y + drop + r * 0.3, r * 0.2, r * 0.14, 'rgba(255,255,255,0.6)', -0.6)
          })
        },

        live(g, dt, shade) {
          const { W, H, s, now } = v
          const breathe = 0.9 + 0.1 * Math.sin(now * 1.1)
          g.globalAlpha = (light ? 0.34 : 0.45) * breathe * shade.low
          const r = s * 0.42
          g.drawImage(glow, lamp.x - r, lamp.y - r, r * 2, r * 2)
          for (let i = 0; i < 6; i++) {
            const x = rnd(i + 8) * W + Math.sin(now * 0.12 + i) * 30
            const y = H - s * (0.2 + rnd(i + 18) * 0.7)
            const big = 50 + rnd(i + 28) * 60
            g.globalAlpha = (light ? 0.1 : 0.13) * (0.7 + 0.3 * Math.sin(now * 0.5 + i * 2)) * shade.low
            g.drawImage(rosy, x - big, y - big, big * 2, big * 2)
          }
          const count = Math.max(14, Math.min(hearts.length, Math.round((W * H) / 48000)))
          for (let i = 0; i < count; i++) {
            const h = hearts[i]
            h.y = (h.y - (h.sp * dt) / H + 1) % 1
            h.ph += dt * 0.8
            // fades out as it climbs, and in again at the bottom
            g.globalAlpha = 0.55 * Math.min(1, h.y * 3, (1 - h.y) * 8)
            g.fillStyle = pal.floating[h.c]
            heart(g, h.x * W + Math.sin(h.ph) * 14, h.y * (H + 20) - 10, h.r)
          }
        }
      }
    }
  })
}
