import { useEffect, useRef, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import { useDecor } from '../lib/festive'
import type { Decor } from '@shared/festive'
import { createScene, type Holiday, type Scene } from './festive/engine'
import { noel } from './festive/noel'
import { halloween } from './festive/halloween'
import { easter } from './festive/easter'
import { newyear } from './festive/newyear'
import { valentine } from './festive/valentine'

/*
 * Holiday backdrop, drawn BEHIND the page content (the sidebar and the title bar
 * stay untouched): a garland under the title bar, a low scene at the bottom and
 * a light animation (30 fps). The garland and the bottom scene fade while page
 * content passes over them. reduceMotion keeps a still frame and the loop stops
 * while the window is hidden. Which decor shows follows the `festive` setting
 * and the date (see shared/festive).
 */

const FRAME_MS = 1000 / 31
const HOLIDAYS: Record<Decor, Holiday> = { noel, halloween, easter, newyear, valentine }

function FestiveCanvas({ decor, reduceMotion }: { decor: Decor; reduceMotion: boolean }): ReactNode {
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
      scene = createScene(HOLIDAYS[decor], top, low, front)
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
  }, [decor, reduceMotion])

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
  const decor = useDecor(settings.festive, settings.decor)
  // Leave the ultra-rare secret skins pristine: no festive overlay on top of them.
  if (settings.secretSkin !== 'none' || !decor) return null
  return (
    <div className="fx-festive" aria-hidden data-decor={decor}>
      {/* keyed: a new decor gets fresh canvases, faded state included */}
      <FestiveCanvas key={decor} decor={decor} reduceMotion={settings.reduceMotion} />
    </div>
  )
}
