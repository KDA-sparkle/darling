import { TAU, softDot, type Painter, type Stage } from './engine'
import { holiday, landmark, oval, rnd, swags, type View } from './art'

/*
 * New Year: bunting with little stars, a city at night with a clock tower at
 * midnight, slow soft fireworks and falling confetti. Nothing flashes: a burst
 * is a ring of small sparks that opens and fades over two seconds.
 */

const DARK = {
  far: ['rgba(62,78,136,0.42)', 'rgba(34,42,80,0.30)'],
  near: ['rgba(44,56,104,0.90)', 'rgba(18,24,48,0.88)'],
  edge: 'rgba(160,180,255,0.20)',
  window: '#ffd98a',
  cool: '#a9c4ff',
  face: '#fff1c4',
  water: 'rgba(30,44,90,0.55)',
  wire: '#6676a8',
  star: '#ffe39a',
  sparks: ['#ffd36e', '#ff8fb0', '#8fc4ff', '#9be8b4', '#c9a6ff'],
  confetti: ['#f4c75c', '#f07fa6', '#7fb4f2', '#8fd6a6', '#b99cf0']
}

const LIGHT: typeof DARK = {
  far: ['rgba(188,198,236,0.62)', 'rgba(214,220,244,0.40)'],
  near: ['rgba(150,164,216,0.90)', 'rgba(186,196,234,0.92)'],
  edge: 'rgba(90,104,170,0.35)',
  window: '#fff3c9',
  cool: '#ffffff',
  face: '#fffaf0',
  water: 'rgba(160,178,230,0.55)',
  wire: '#7482b4',
  star: '#e8a415',
  sparks: ['#d8930f', '#e0457c', '#2f7fd8', '#1f9d68', '#8a55d8'],
  confetti: ['#eab02c', '#e85d8c', '#4f93e0', '#4cb981', '#9a74e0']
}

const PENNANTS = ['#e9b949', '#5e8fe0', '#e56f9a', '#9a7ae0']

type Ctx = CanvasRenderingContext2D

interface Shell {
  x: number // 0..1 of the width
  y: number // 0..1 of the sky
  r: number
  c: number
  age: number
}

const RISE = 0.8
const LIFE = 3.2

function star(g: Ctx, x: number, y: number, r: number): void {
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2
    const d = i % 2 ? r * 0.45 : r
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
  }
  g.fill()
}

function city(
  g: Ctx,
  v: View,
  [top, bottom]: string[],
  seed: number,
  scale: number,
  lit: (x: number, y: number, k: number) => void,
  edge: string
): void {
  const fill = g.createLinearGradient(0, v.H - v.s * scale, 0, v.H)
  fill.addColorStop(0, top)
  fill.addColorStop(1, bottom)
  const base = v.H - v.s * 0.13
  for (let i = 0, x = -12; x < v.W; i++) {
    const w = 24 + rnd(seed + i) * 34
    // lower in the middle of the page, where the content sits
    const side = Math.min(1, Math.abs((x + w / 2) / v.W - 0.5) * 2.4)
    const h = v.s * scale * (0.3 + rnd(seed + i + 500) * 0.7) * (0.55 + side * 0.45)
    const y = base - h
    g.fillStyle = fill
    g.fillRect(x, y, w, h + 2)
    g.fillStyle = edge
    g.fillRect(x, y, w, 1.2)
    const roof = rnd(seed + i + 900)
    g.fillStyle = fill
    if (roof > 0.78) g.fillRect(x + w * 0.3, y - 7, w * 0.4, 7)
    else if (roof > 0.62) g.fillRect(x + w / 2 - 0.8, y - 14, 1.6, 14)
    for (let wy = y + 6, row = 0; wy < base - 6; wy += 9, row++)
      for (let wx = x + 5, col = 0; wx < x + w - 6; wx += 8, col++) lit(wx, wy, rnd(seed + i * 97 + row * 13 + col))
    x += w + 1 + rnd(seed + i + 1300) * 5
  }
}

export function newyear(stage: Stage): Painter {
  return holiday(stage, 1.7, (v) => {
    // three bursts already open, so a still frame shows the celebration
    const shells: Shell[] = [
      { x: 0.11, y: 0.66, r: 62, c: 0, age: RISE + 1 },
      { x: 0.87, y: 0.5, r: 76, c: 1, age: RISE + 0.8 },
      { x: 0.66, y: 0.84, r: 46, c: 2, age: RISE + 1.4 }
    ]
    let next = 0.6
    let launched = 3
    const confetti = Array.from({ length: 56 }, (_, i) => ({
      x: rnd(i + 7),
      y: rnd(i + 70),
      sp: 16 + rnd(i + 140) * 22,
      ph: rnd(i + 210) * TAU,
      c: i % 5
    }))

    return (light) => {
      const pal = light ? LIGHT : DARK
      const halo = softDot('#ffd98a', 0)
      const halos = pal.sparks.map((c) => softDot(c, 0))
      let twinkles: { x: number; y: number }[] = []
      let clock = { x: 0, y: 0, r: 0 }

      return {
        scene(g) {
          twinkles = []
          const { W, H, s } = v
          const { x: home, size } = landmark(v)
          if (!light)
            for (let i = 0; i < 70; i++) oval(g, rnd(i + 1) * W, H - s * (0.85 + rnd(i + 101) * 0.8), 0.9, 0.9, 'rgba(220,230,255,0.45)')
          city(g, v, pal.far, 40, 1.02, (x, y, k) => {
            if (k > 0.86) {
              g.fillStyle = pal.window
              g.globalAlpha = 0.45
              g.fillRect(x, y, 2.4, 3)
              g.globalAlpha = 1
            }
          }, pal.edge)
          city(g, v, pal.near, 4000, 0.68, (x, y, k) => {
            if (k < 0.7) return
            g.fillStyle = k > 0.94 ? pal.cool : pal.window
            g.globalAlpha = 0.85
            g.fillRect(x, y, 3, 4)
            g.globalAlpha = 1
            if (k > 0.975) twinkles.push({ x: x + 1.5, y: y + 2 })
          }, pal.edge)

          // clock tower, both hands on midnight
          const w = size * 0.46
          const base = H - s * 0.13
          const top = base - s * 1.12
          g.fillStyle = pal.near[0]
          g.fillRect(home - w / 2, top, w, base - top)
          g.fillRect(home - w * 0.66, top - 4, w * 1.32, 5)
          g.fillRect(home - w * 0.42, top - w * 0.3, w * 0.84, w * 0.3)
          g.beginPath()
          g.moveTo(home - w * 0.56, top - w * 0.28)
          g.lineTo(home, top - w * 1.2)
          g.lineTo(home + w * 0.56, top - w * 0.28)
          g.fill()
          g.fillStyle = pal.star
          star(g, home, top - w * 1.24, 5)
          clock = { x: home, y: top + w * 0.56, r: w * 0.4 }
          oval(g, clock.x, clock.y, clock.r, clock.r, pal.face)
          g.strokeStyle = '#3a3358'
          g.lineWidth = 1
          g.beginPath()
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * TAU
            g.moveTo(clock.x + Math.cos(a) * clock.r * 0.78, clock.y + Math.sin(a) * clock.r * 0.78)
            g.lineTo(clock.x + Math.cos(a) * clock.r * 0.92, clock.y + Math.sin(a) * clock.r * 0.92)
          }
          g.stroke()
          g.lineWidth = 1.8
          g.lineCap = 'round'
          g.beginPath()
          g.moveTo(clock.x, clock.y)
          g.lineTo(clock.x, clock.y - clock.r * 0.68)
          g.moveTo(clock.x, clock.y)
          g.lineTo(clock.x, clock.y - clock.r * 0.45)
          g.stroke()
          g.lineCap = 'butt'
          g.fillStyle = pal.window
          for (let y = clock.y + clock.r + 9; y < base - 9; y += 13) g.fillRect(home - 2, y, 4, 7)

          // river, with the lights broken into short reflections
          g.fillStyle = pal.water
          g.fillRect(0, base, W, H - base)
          g.fillStyle = pal.window
          for (let i = 0; i < W / 14; i++) {
            g.globalAlpha = 0.14 + rnd(i + 61) * 0.3
            g.fillRect(rnd(i + 31) * W, base + 3 + rnd(i + 91) * (H - base - 6), 5 + rnd(i + 121) * 12, 1.4)
          }
          g.globalAlpha = 1
        },

        garland(g) {
          swags(g, v.W, pal.wire, ({ x, y, i }) => {
            if (i % 4 === 3) {
              g.fillStyle = pal.star
              star(g, x, y + 10, 7.5)
              return
            }
            g.fillStyle = PENNANTS[i % PENNANTS.length]
            g.beginPath()
            g.moveTo(x - 7, y - 0.5)
            g.lineTo(x + 7, y - 0.5)
            g.lineTo(x, y + 16)
            g.fill()
            oval(g, x, y + 4.5, 1.6, 1.6, 'rgba(255,255,255,0.75)')
          })
        },

        live(g, dt, shade) {
          const { W, H, s, now } = v
          g.globalAlpha = (light ? 0.2 : 0.3) * shade.low
          g.drawImage(halo, clock.x - clock.r * 2.6, clock.y - clock.r * 2.6, clock.r * 5.2, clock.r * 5.2)
          for (const [i, t] of twinkles.entries()) {
            g.globalAlpha = (0.2 + 0.2 * Math.sin(now * 0.9 + i * 2.3)) * shade.low
            g.drawImage(halo, t.x - 6, t.y - 6, 12, 12)
          }

          next -= dt
          if (next <= 0 && shells.length < 5) {
            next = 0.7 + Math.random() * 0.8
            // alternate sides, away from the middle of the page more often than not
            const side = launched++ % 2
            shells.push({ x: (side ? 0.62 : 0.06) + Math.random() * 0.32, y: 0.3 + Math.random() * 0.7, r: 44 + Math.random() * 38, c: launched % 5, age: 0 })
          }
          const top = H * 0.14
          const low = Math.max(top + 40, H - s * 1.75)
          for (let n = shells.length - 1; n >= 0; n--) {
            const shell = shells[n]
            shell.age += dt
            if (shell.age >= LIFE) {
              shells.splice(n, 1)
              continue
            }
            const x = shell.x * W
            const y = top + shell.y * (low - top)
            const color = pal.sparks[shell.c]
            g.fillStyle = color
            g.strokeStyle = color
            g.lineCap = 'round'
            if (shell.age < RISE) {
              const k = shell.age / RISE
              const at = (q: number): number => H - s * 0.5 + (y - (H - s * 0.5)) * q * (2 - q)
              g.globalAlpha = 0.45 * shade.low
              g.lineWidth = 1.6
              g.beginPath()
              g.moveTo(x, at(Math.max(0, k - 0.18)))
              g.lineTo(x, at(k))
              g.stroke()
              continue
            }
            const k = (shell.age - RISE) / (LIFE - RISE)
            const open = (q: number): number => shell.r * (1 - Math.pow(1 - q, 3))
            const fade = Math.min(1, k * 6) * (1 - k * k) * shade.low
            const sparks = 30
            const bloom = open(k) * 1.15
            g.globalAlpha = (light ? 0.1 : 0.14) * fade
            g.drawImage(halos[shell.c], x - bloom, y - bloom, bloom * 2, bloom * 2)
            g.lineWidth = 1.3
            for (let ring = 0; ring < 2; ring++) {
              const size = ring ? 0.58 : 1
              for (let i = 0; i < sparks / (ring + 1); i++) {
                const a = (i / (sparks / (ring + 1))) * TAU + ring * 0.4 + shell.c
                const far = open(k) * size * (0.9 + 0.1 * rnd(i + ring * 50))
                const near = open(Math.max(0, k - 0.12)) * size * 0.9
                const drop = k * k * 22
                g.globalAlpha = 0.4 * fade
                g.beginPath()
                g.moveTo(x + Math.cos(a) * near, y + Math.sin(a) * near + drop * 0.6)
                g.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far + drop)
                g.stroke()
                g.globalAlpha = 0.85 * fade
                g.beginPath()
                g.arc(x + Math.cos(a) * far, y + Math.sin(a) * far + drop, 1.5, 0, TAU)
                g.fill()
              }
            }
          }

          const count = Math.max(22, Math.min(confetti.length, Math.round((W * H) / 26000)))
          for (let i = 0; i < count; i++) {
            const c = confetti[i]
            c.y = (c.y + (c.sp * dt) / H) % 1
            c.ph += dt * 1.6
            const x = c.x * W + Math.sin(c.ph * 0.6) * 12
            const y = c.y * (H + 12) - 6
            const flip = 0.25 + 0.75 * Math.abs(Math.cos(c.ph))
            g.save()
            g.translate(x, y)
            g.rotate(c.ph * 0.5)
            g.globalAlpha = 0.6
            g.fillStyle = pal.confetti[c.c]
            g.fillRect(-2.2, -3.4 * flip, 4.4, 6.8 * flip)
            g.restore()
          }
        }
      }
    }
  })
}
