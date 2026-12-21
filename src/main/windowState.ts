// Remembers the main window's position, size and maximized state across runs,
// at userData/data/window.json. Without this the window always reopens centered
// on the primary display, so an auto-update relaunch yanks it off whatever
// monitor the user had it on. Saved bounds are only reused when they still land
// on a connected display (a monitor can be unplugged between runs).

import { app, screen, type BrowserWindow, type Rectangle } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(app.getPath('userData'), 'data')
const file = join(dir, 'window.json')

export interface WinState {
  bounds?: Rectangle
  maximized?: boolean
}

function num(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function readWinState(): WinState {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { bounds?: Partial<Rectangle>; maximized?: unknown }
    const b = raw.bounds
    const bounds =
      b && num(b.x) && num(b.y) && num(b.width) && num(b.height) && b.width > 0 && b.height > 0
        ? { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
        : undefined
    return { bounds, maximized: raw.maximized === true }
  } catch {
    return {}
  }
}

function persist(s: WinState): void {
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* already exists */
  }
  try {
    writeFileSync(file, JSON.stringify(s, null, 2), 'utf8')
  } catch {
    /* best effort; a lost window position is not worth crashing over */
  }
}

/** A saved rect is usable only if a real chunk of it overlaps a connected display. */
export function boundsVisible(b: Rectangle): boolean {
  return screen.getAllDisplays().some((d) => {
    const wa = d.workArea
    const ix = Math.max(b.x, wa.x)
    const iy = Math.max(b.y, wa.y)
    const ir = Math.min(b.x + b.width, wa.x + wa.width)
    const ib = Math.min(b.y + b.height, wa.y + wa.height)
    const overlap = Math.max(0, ir - ix) * Math.max(0, ib - iy)
    return overlap > 200 * 100 // at least ~a corner of the window is on this screen
  })
}

/** Save bounds + maximized as they change (debounced), so the next run restores them. */
export function trackWindow(win: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const save = (): void => {
    if (win.isDestroyed()) return
    // Normal (un-maximized) bounds, so un-maximizing after a restore is sane.
    const bounds = win.getNormalBounds()
    persist({ bounds, maximized: win.isMaximized() })
  }
  const schedule = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, 400)
  }
  win.on('resize', schedule)
  win.on('move', schedule)
  win.on('maximize', save)
  win.on('unmaximize', save)
  win.on('close', save)
}
