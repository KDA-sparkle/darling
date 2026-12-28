import { TAU, type Painter, type Stage } from './engine'

/*
 * The vocabulary the holiday scenes share: the painter frame, rolling ridges,
 * the garland wire and a few shapes.
 */

export interface View {
  W: number
  H: number
  /** Height of the bottom scene. */
  s: number
  now: number
}

export interface Art {
  scene(g: CanvasRenderingContext2D): void
  garland(g: CanvasRenderingContext2D): void
  live(g: CanvasRenderingContext2D, dt: number, shade: { top: number; low: number }): void
}

const sceneHeight = (h: number): number => Math.max(92, Math.min(172, h * 0.19))

/**
 * Turns a holiday into a painter. `setup` runs once and keeps the moving parts;
 * what it returns is rebuilt for each light or dark theme. `tall` is the height
 * of the scenery, in scene heights.
 */
export function holiday(stage: Stage, tall: number, setup: (v: View) => (light: boolean) => Art): Painter {
  const v: View = { W: 0, H: 0, s: 0, now: 0 }
  const paint = setup(v)
  let art = paint(stage.light)
  const sync = (): void => {
    v.W = stage.w
    v.H = stage.h
    v.s = sceneHeight(stage.h)
    v.now = stage.now
  }
  return {
    theme() {
      art = paint(stage.light)
    },
    scenery() {
      sync()
      stage.low.clearRect(0, 0, v.W, v.H)
      art.scene(stage.low)
      stage.top.clearRect(0, 0, v.W, stage.garlandH)
      art.garland(stage.top)
    },
    live(dt) {
      sync()
      stage.fg.clearRect(0, 0, v.W, v.H)
      art.live(stage.fg, dt, stage.shade)
      stage.fg.globalAlpha = 1
    },
    lowHeight: (h) => Math.ceil(sceneHeight(h) * tall + 56),
    reach: () => sceneHeight(stage.h) * 1.25
  }
}

/** A stable pseudo-random 0..1: a resize never reshuffles the scenery. */
export const rnd = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Where the right-hand landmark stands, and how big it is. */
export const landmark = (v: View): { x: number; size: number } => ({
  x: v.W - Math.max(104, Math.min(230, v.W * 0.13)),
  size: Math.max(54, Math.min(88, v.s * 0.52))
})

/** Height (y) of one of the three ridges at x. */
export function ridge(v: View, layer: number, x: number): number {
  const [lift, amp, len, ph] = [
    [0.6, 0.11, 150, 1.9],
    [0.4, 0.07, 124, 3.6],
    [0.2, 0.05, 182, 5.1]
  ][layer]
  return v.H - v.s * lift + v.s * amp * (Math.sin(x / len + ph) + 0.35 * Math.sin(x / (len * 0.41) + ph * 2))
}

/** A filled ridge with a soft crest line: [top, bottom, crest] colours. */
export function hill(g: CanvasRenderingContext2D, v: View, layer: number, [top, bottom, crest]: string[]): void {
  const fill = g.createLinearGradient(0, v.H - v.s * [0.75, 0.5, 0.28][layer], 0, v.H)
  fill.addColorStop(0, top)
  fill.addColorStop(1, bottom)
  const trace = (): void => {
    g.moveTo(0, ridge(v, layer, 0))
    for (let x = 4; x < v.W + 4; x += 4) g.lineTo(x, ridge(v, layer, x))
  }
  g.beginPath()
  trace()
  g.lineTo(v.W, v.H)
  g.lineTo(0, v.H)
  g.closePath()
  g.fillStyle = fill
  g.fill()
  g.beginPath()
  trace()
  g.strokeStyle = crest
  g.lineWidth = 1.25
  g.stroke()
}

export interface Hung {
  x: number
  y: number
  i: number
}

/** A garland wire in even swags; `item` hangs something (up to 17px) at each point. */
export function swags(
  g: CanvasRenderingContext2D,
  width: number,
  wire: string,
  item: (at: Hung) => void,
  dress?: (x: number, y: number, d: number) => void
): void {
  const edge = 12
  const spans = Math.max(2, Math.round(width / 190))
  const span = (width - edge * 2) / spans
  const wireY = (u: number): number => 3 + 52 * u * (1 - u)
  g.lineCap = 'round'
  for (let n = 0; n < spans; n++) {
    const x0 = edge + n * span
    g.strokeStyle = wire
    g.lineWidth = 1.8
    g.beginPath()
    g.moveTo(x0, wireY(0))
    g.quadraticCurveTo(x0 + span / 2, 29, x0 + span, wireY(1))
    g.stroke()
    if (dress) for (let d = 6; d < span; d += 9) dress(x0 + d, wireY(d / span), d)
    for (let k = 0; k < 4; k++) {
      const u = (k + 0.75) / 4.5
      item({ x: x0 + u * span, y: wireY(u), i: n * 4 + k })
    }
  }
  g.lineCap = 'butt'
}

export function oval(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string | CanvasGradient,
  turn = 0
): void {
  g.beginPath()
  g.ellipse(x, y, rx, ry, turn, 0, TAU)
  g.fillStyle = color
  g.fill()
}

/** A heart of half-width r centred on (x, y). Fills with the current style. */
export function heart(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath()
  g.moveTo(x, y + r * 0.95)
  g.bezierCurveTo(x - r * 1.55, y - r * 0.05, x - r * 0.85, y - r * 1.2, x, y - r * 0.4)
  g.bezierCurveTo(x + r * 0.85, y - r * 1.2, x + r * 1.55, y - r * 0.05, x, y + r * 0.95)
  g.fill()
}
