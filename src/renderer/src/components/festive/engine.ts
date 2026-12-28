/*
 * The seasonal backdrop engine, shared by every holiday: three canvases (the
 * garland strip, the bottom scene, the full-page live layer). The first two are
 * painted once per size or theme; only the live layer is redrawn.
 */

export const TAU = Math.PI * 2
export const GARLAND_H = 48
const DIMMED = 0.1 // decoration under page content: text keeps its contrast

/** A round soft dot, pre-rendered once and stamped with drawImage. */
export function softDot(color: string, core: number): HTMLCanvasElement {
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

/** What a holiday painter reads: the page size, the theme and the layers. */
export interface Stage {
  w: number
  h: number
  /** Seconds since the backdrop started. */
  now: number
  light: boolean
  /** The theme already has a moon in its sky. */
  moonTaken: boolean
  garlandH: number
  top: CanvasRenderingContext2D
  low: CanvasRenderingContext2D
  fg: CanvasRenderingContext2D
  /** Current opacity of what page content covers. */
  shade: { top: number; low: number }
}

export interface Painter {
  /** The page theme changed: swap palettes. */
  theme(): void
  /** Paints the static layers (garland and bottom scene). */
  scenery(): void
  /** Repaints the live layer. dt 0 paints a still frame. */
  live(dt: number): void
  /** Height of the bottom canvas for a page of height h. */
  lowHeight(h: number): number
  /** Distance from the bottom edge that the scene reaches into. */
  reach(): number
}

export type Holiday = (stage: Stage) => Painter

export interface Scene {
  resize(w: number, h: number, dpr: number): void
  retheme(): void
  frame(dt: number, t: number): void
  /** Fades what page content covers: the garland (top) and the bottom scene. */
  cover(top: boolean, low: boolean, instant: boolean): void
  reach(): number
}

/** Light or dark scenery, read from the page colour of whatever theme is active. */
function isLight(): boolean {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg')
  const [r = 0, g = 0, b = 0] = bg.trim().split(/[\s,]+/).map(Number)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140
}

// A theme that already has a moon in its sky (ThemeAmbient) gets no second one.
const themeHasMoon = (): boolean => document.documentElement.dataset.theme === 'midnight'

export function createScene(
  holiday: Holiday,
  top: HTMLCanvasElement,
  low: HTMLCanvasElement,
  front: HTMLCanvasElement
): Scene | null {
  const topCtx = top.getContext('2d')
  const lowCtx = low.getContext('2d')
  const fg = front.getContext('2d')
  if (!topCtx || !lowCtx || !fg) return null
  const shade = { top: 1, low: 1 }
  const aim = { top: 1, low: 1 }
  const stage: Stage = {
    w: 0,
    h: 0,
    now: 0,
    light: isLight(),
    moonTaken: themeHasMoon(),
    garlandH: GARLAND_H,
    top: topCtx,
    low: lowCtx,
    fg,
    shade
  }
  const painter = holiday(stage)

  return {
    resize(w, h, dpr) {
      const scale = Math.min(dpr, 2)
      const W = (stage.w = Math.max(2, w))
      const H = (stage.h = Math.max(2, h))
      const lowH = Math.min(H, painter.lowHeight(H))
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
      painter.scenery()
      painter.live(0)
    },
    retheme() {
      const light = isLight()
      const moonTaken = themeHasMoon()
      if (light === stage.light && moonTaken === stage.moonTaken) return
      stage.light = light
      stage.moonTaken = moonTaken
      painter.theme()
      painter.scenery()
      painter.live(0)
    },
    frame(dt, t) {
      stage.now = t
      const ease = Math.min(1, dt * 7)
      shade.top += (aim.top - shade.top) * ease
      shade.low += (aim.low - shade.low) * ease
      painter.live(dt)
    },
    cover(coverTop, coverLow, instant) {
      aim.top = coverTop ? DIMMED : 1
      aim.low = coverLow ? DIMMED : 1
      top.style.opacity = String(aim.top)
      low.style.opacity = String(aim.low)
      if (!instant) return
      Object.assign(shade, aim)
      painter.live(0)
    },
    reach: () => painter.reach()
  }
}
