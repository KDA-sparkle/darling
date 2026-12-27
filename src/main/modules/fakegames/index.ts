import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync } from 'node:fs'
import { join, dirname, resolve, sep } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { FG, type CatalogInfo, type FakeGamesState, type GameEntry, type RunningGame } from '@shared/fakegames'

const DETECTABLE_URL = 'https://discord.com/api/v10/applications/detectable'

interface Running {
  proc: ChildProcess
  meta: RunningGame
  questTimer: NodeJS.Timeout | null
}

export function setupFakeGames(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'fakegames')
  const gamesDir = join(dir, 'games')
  const catalogPath = join(dir, 'catalog.json')
  const cfgPath = join(dir, 'stub.cfg')
  mkdirSync(gamesDir, { recursive: true })

  let catalog: GameEntry[] = []
  let info: CatalogInfo = { count: 0, loadedAt: null, source: 'none', error: null, loading: false }
  let favorites: string[] = []
  const running = new Map<string, Running>() // keyed by exePath

  // --- stub binary ---------------------------------------------------------
  const stubPath = app.isPackaged
    ? join(process.resourcesPath, 'fakegames', 'stub.exe')
    : join(app.getAppPath(), 'resources', 'fakegames', 'stub.exe')
  const stubAvailable = (): boolean => existsSync(stubPath)

  // --- persisted favorites -------------------------------------------------
  const favPath = join(dir, 'favorites.json')
  try {
    favorites = JSON.parse(readFileSync(favPath, 'utf8'))
    if (!Array.isArray(favorites)) favorites = []
  } catch {
    favorites = []
  }
  const saveFavs = (): void => {
    try {
      writeFileSync(favPath, JSON.stringify(favorites))
    } catch {
      /* best effort */
    }
  }

  // --- catalog -------------------------------------------------------------
  function loadCache(): void {
    try {
      const raw = JSON.parse(readFileSync(catalogPath, 'utf8'))
      if (Array.isArray(raw) && raw.length) {
        catalog = raw as GameEntry[]
        info = { count: catalog.length, loadedAt: statSync(catalogPath).mtimeMs, source: 'cache', error: null, loading: false }
      }
    } catch {
      /* no cache yet */
    }
  }

  function pickExe(executables: unknown): string | null {
    if (!Array.isArray(executables)) return null
    let best: string | null = null
    let bestDepth = Infinity
    for (const e of executables) {
      if (!e || typeof e !== 'object') continue
      const ex = e as { os?: string; is_launcher?: boolean; name?: string }
      if (ex.os !== 'win32' || ex.is_launcher === true) continue
      let p = (ex.name ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      if (!p || /[<>:"|?*~]/.test(p)) continue
      const parts = p.split('/')
      if (parts.some((s) => s === '.' || s === '..')) continue
      if (parts.length >= bestDepth) continue
      best = p
      bestDepth = parts.length
    }
    if (!best) return null
    best = best.replace(/\//g, '\\')
    if (!best.toLowerCase().endsWith('.exe')) best += '.exe'
    return best
  }

  async function fetchCatalog(): Promise<void> {
    info = { ...info, loading: true, error: null }
    push()
    try {
      const res = await fetch(DETECTABLE_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const arr = (await res.json()) as unknown[]
      const list: GameEntry[] = []
      for (const o of arr) {
        if (!o || typeof o !== 'object') continue
        const g = o as { id?: string; name?: string; executables?: unknown; icon_hash?: string }
        const exe = pickExe(g.executables)
        if (!g.name || !g.id || !exe) continue
        const iconHash = g.icon_hash ?? ''
        list.push({
          id: g.id,
          name: g.name,
          exePath: exe,
          iconHash,
          iconUrl: iconHash ? `https://cdn.discordapp.com/app-icons/${g.id}/${iconHash}.png?size=64` : null
        })
      }
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      catalog = list
      writeFileSync(catalogPath, JSON.stringify(list), 'utf8')
      info = { count: list.length, loadedAt: Date.now(), source: 'network', error: null, loading: false }
    } catch (err) {
      info = { ...info, loading: false, source: catalog.length ? 'cache' : 'none', error: (err as Error).message }
    }
    push()
  }

  // --- stub launch / stop --------------------------------------------------
  function writeCfg(): void {
    try {
      writeFileSync(cfgPath, 'color=#D61F45\nsize=m\ncorner=br\nlang=fr\nmode=show\n', 'utf8')
    } catch {
      /* best effort */
    }
  }

  function launch(id: string, kind: 'manual' | 'quest', minutes?: number): void {
    const game = catalog.find((g) => g.id === id)
    if (!game) throw new Error('Game not found in catalog')
    if (!stubAvailable()) throw new Error('Stub executable is missing')
    if (running.has(game.exePath)) return // already running

    const rootFull = resolve(gamesDir) + sep
    const target = resolve(join(gamesDir, game.exePath))
    if (!target.toLowerCase().startsWith(rootFull.toLowerCase())) throw new Error(`Refused path: ${game.exePath}`)

    mkdirSync(dirname(target), { recursive: true })
    if (!existsSync(target) || statSync(target).size !== statSync(stubPath).size) copyFileSync(stubPath, target)
    writeCfg()

    const args = [
      '--title', game.name.replace(/"/g, "'"),
      '--slot', String(running.size),
      '--mode', 'show',
      '--color', '#D61F45',
      '--size', 'm',
      '--corner', 'br',
      '--lang', 'fr',
      '--config', cfgPath
    ]
    if (game.iconUrl) args.push('--icon', game.iconUrl)

    const proc = spawn(target, args, { cwd: dirname(target), windowsHide: false, detached: false })
    const questEndsAt = kind === 'quest' && minutes ? Date.now() + minutes * 60_000 : null
    const meta: RunningGame = { id: game.id, name: game.name, exePath: game.exePath, iconUrl: game.iconUrl, startedAt: Date.now(), kind, questEndsAt }

    let questTimer: NodeJS.Timeout | null = null
    if (questEndsAt) questTimer = setTimeout(() => stop(game.exePath), minutes! * 60_000)

    const release = (): void => {
      const r = running.get(game.exePath)
      if (r?.proc !== proc) return // already relaunched: leave the new session alone
      if (r.questTimer) clearTimeout(r.questTimer)
      running.delete(game.exePath)
      push()
    }
    proc.on('exit', release)
    // Spawn failures (ENOENT/EPERM) emit 'error', not 'exit'; unhandled it would crash main.
    proc.on('error', (err) => {
      console.warn(`[fakegames] ${game.name}: ${err.message}`)
      release()
    })
    running.set(game.exePath, { proc, meta, questTimer })
    push()
  }

  function stop(exePath: string): void {
    const r = running.get(exePath)
    if (!r) return
    if (r.questTimer) clearTimeout(r.questTimer)
    try {
      r.proc.kill()
    } catch {
      /* already gone */
    }
    running.delete(exePath)
    push()
  }

  function stopAll(): void {
    for (const key of [...running.keys()]) stop(key)
  }

  // --- state push ----------------------------------------------------------
  function state(): FakeGamesState {
    const favoriteGames = favorites
      .map((id) => catalog.find((g) => g.id === id))
      .filter((g): g is GameEntry => !!g)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    return {
      catalog: info,
      running: [...running.values()].map((r) => r.meta).sort((a, b) => b.startedAt - a.startedAt),
      favorites,
      favoriteGames,
      stubAvailable: stubAvailable()
    }
  }
  function push(): void {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(FG.changed, state())
  }

  // --- IPC -----------------------------------------------------------------
  ipcMain.handle(FG.getState, () => state())
  ipcMain.handle(FG.search, (_e, query: string) => {
    const q = String(query ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim()
    const base = q
      ? catalog.filter((g) => g.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q))
      : catalog
    return base.slice(0, 200)
  })
  ipcMain.handle(FG.refresh, async () => {
    await fetchCatalog()
    return state()
  })
  ipcMain.handle(FG.launch, (_e, id: string) => {
    launch(id, 'manual')
    return state()
  })
  ipcMain.handle(FG.stop, (_e, exePath: string) => {
    stop(exePath)
    return state()
  })
  ipcMain.handle(FG.stopAll, () => {
    stopAll()
    return state()
  })
  ipcMain.handle(FG.toggleFav, (_e, id: string) => {
    favorites = favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id]
    saveFavs()
    return state()
  })
  ipcMain.handle(FG.startQuest, (_e, payload: { id: string; minutes: number }) => {
    const minutes = Math.max(1, Math.min(600, Math.round(payload?.minutes || 15)))
    launch(payload.id, 'quest', minutes)
    return state()
  })

  // Initial load: cache first (instant), then refresh from network in the background.
  loadCache()
  void fetchCatalog()

  return () => stopAll()
}
