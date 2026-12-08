import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BG, type BgImport, type BgLog, type BgLogLevel, type BgResult, type BgRunning, type BgState } from '@shared/badges'
import { revealEntry } from '../../vault'
import { loadGames, type BgGame } from './catalog'
import { fetchProfile } from './profile'
import { generateFingerprint } from './fingerprint'
import {
  ScienceClient,
  buildSuperProps,
  distributeHours,
  fetchProps,
  readAnalyticsToken,
  scheduleSessions,
  splitSessions,
  userIdFromToken,
  type ScienceCtx
} from './science'

const AUTH_MAX_AGE = 12 * 3600 * 1000
const PROPS_CACHE_TTL = 3600 * 1000
const BATCH_SIZE = 5
const BATCH_DELAY = 1000
const STREAM_HEARTBEAT_MS = 60_000

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const rid = (): string => Math.random().toString(36).slice(2)

interface Persisted {
  cookie: string
  fingerprint: string
  usedGames: string[]
  totalGames: number
  totalHours: number
  totalStreamHours: number
  propsCache: Record<string, unknown> | null
  propsCachedAt: number
}

function defaults(): Persisted {
  return {
    cookie: '',
    fingerprint: '',
    usedGames: [],
    totalGames: 0,
    totalHours: 0,
    totalStreamHours: 0,
    propsCache: null,
    propsCachedAt: 0
  }
}

export function setupBadges(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'badges')
  const statePath = join(dir, 'state.json')

  const persist = (): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(statePath, JSON.stringify(p, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  const loadPersisted = (): Persisted => {
    try {
      const raw = JSON.parse(readFileSync(statePath, 'utf8'))
      return { ...defaults(), ...raw }
    } catch {
      return defaults()
    }
  }

  const p = loadPersisted()

  // ---- in-memory (token never persisted here: it comes from the vault) ----
  let token = ''
  let user: string | null = null
  let analyticsToken = ''
  let fetchedAt = 0
  let games: BgGame[] = []
  let logs: BgLog[] = []
  let running: BgRunning = null
  let streamLive = false
  let streamAbort = false
  let profile: BgState['profile'] = null

  const ctx: ScienceCtx = {
    token: '',
    cookie: p.cookie,
    fingerprint: p.fingerprint,
    analyticsToken: '',
    superProps: '',
    heartbeatSession: '',
    launchSignature: ''
  }
  let client: ScienceClient | null = null

  const state = (): BgState => ({
    hasToken: !!token,
    user,
    hasCookie: !!p.cookie.trim(),
    hasFingerprint: !!p.fingerprint,
    gamesLoaded: games.length,
    authReady: !!analyticsToken,
    running,
    streamLive,
    totals: { games: p.totalGames, hours: p.totalHours, streamHours: p.totalStreamHours },
    profile,
    logs: logs.slice(-300)
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(BG.event, state())
  }
  const log = (level: BgLogLevel, target: string, msg: string): void => {
    logs.push({ ts: Date.now(), level, target, msg })
    if (logs.length > 400) logs = logs.slice(-300)
    emit()
  }

  const cachedProps = async (): Promise<Record<string, unknown>> => {
    if (p.propsCache && Date.now() - p.propsCachedAt < PROPS_CACHE_TTL) return p.propsCache
    const props = await fetchProps()
    p.propsCache = props
    p.propsCachedAt = Date.now()
    persist()
    return props
  }

  // Fresh session (heartbeat id + launch signature + super-properties).
  const newSession = async (): Promise<void> => {
    const props = await cachedProps()
    ctx.heartbeatSession = rid() + '-' + rid()
    ctx.launchSignature = rid() + '-' + rid()
    ctx.superProps = buildSuperProps(props, ctx.launchSignature, ctx.heartbeatSession)
    ctx.token = token
    ctx.cookie = p.cookie
    ctx.fingerprint = p.fingerprint
    client = new ScienceClient(ctx)
  }

  const ensureAuth = async (force = false): Promise<void> => {
    const stale = !analyticsToken || Date.now() - fetchedAt > AUTH_MAX_AGE
    if (!force && !stale) return
    await newSession()
    analyticsToken = await readAnalyticsToken(token, ctx.superProps)
    ctx.analyticsToken = analyticsToken
    fetchedAt = Date.now()
  }

  const selectGames = (count: number): BgGame[] => {
    const avail = new Set(games.map((g) => g.id))
    const unused = games.filter((g) => !p.usedGames.includes(g.id)).map((g) => g.id)
    // light shuffle for variety
    for (let i = unused.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[unused[i], unused[j]] = [unused[j], unused[i]]
    }
    const used = p.usedGames.filter((id) => avail.has(id))
    let sel: string[]
    if (unused.length >= count) sel = unused.slice(0, count)
    else sel = [...unused, ...used.slice(0, count - unused.length)]
    p.usedGames = [...p.usedGames.filter((id) => !sel.includes(id)), ...sel]
    const byId = new Map(games.map((g) => [g.id, g]))
    return sel.map((id) => byId.get(id)).filter((g): g is BgGame => !!g)
  }

  const chunk = <T,>(arr: T[], size: number): T[][] => {
    const out: T[][] = []
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
    return out
  }

  // Core batch runner: posts chunked events, refreshes auth on 401/403.
  const runBatches = async (
    selected: BgGame[],
    build: (g: BgGame) => Record<string, unknown>[],
    label: string
  ): Promise<number> => {
    let sent = 0
    const chunks = chunk(selected, BATCH_SIZE)
    for (let i = 0; i < chunks.length; i++) {
      const events = chunks[i].flatMap(build)
      if (!events.length) continue
      let status = client ? await client.post(events) : 0
      if ((status === 401 || status === 403) && token) {
        try {
          await ensureAuth(true)
          status = client ? await client.post(events) : 0
          log('info', 'auth', 'token rafraîchi')
        } catch (e) {
          log('error', 'auth', (e as Error).message)
        }
      }
      if (status === 200 || status === 204) {
        sent += chunks[i].length
        log('sent', label, `${sent}/${selected.length}`)
      } else {
        log('warn', label, `[${status}] lot ${i + 1}`)
      }
      if (i < chunks.length - 1) await sleep(BATCH_DELAY)
    }
    return sent
  }

  const resolveToken = (opts: { vaultId?: string; token?: string }): string | null => {
    if (opts.vaultId) return revealEntry(opts.vaultId)
    const t = (opts.token ?? '').trim()
    return t || null
  }

  const refreshProfileInner = async (): Promise<void> => {
    if (!token) return
    try {
      profile = await fetchProfile(token, ctx.superProps)
      emit()
    } catch {
      /* non-fatal */
    }
  }

  // ------------------------------------------------------------- handlers
  ipcMain.handle(BG.getState, () => state())

  ipcMain.handle(BG.useToken, async (_e, opts: { vaultId?: string; token?: string }): Promise<BgResult> => {
    const t = resolveToken(opts)
    if (!t) return { ok: false, error: 'No token provided' }
    token = t
    ctx.token = t
    try {
      if (!games.length) {
        log('info', 'games', 'chargement du catalogue…')
        games = await loadGames()
        log(games.length ? 'ok' : 'error', 'games', `${games.length} jeux`)
      }
      await ensureAuth(true)
      user = userIdFromToken(t) || null
      log('ok', 'auth', 'prêt')
      void refreshProfileInner()
      if (profile?.username) user = profile.username
      emit()
      return { ok: true, user: user ?? undefined }
    } catch (e) {
      token = ''
      ctx.token = ''
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BG.forget, () => {
    streamAbort = true
    token = ''
    ctx.token = ''
    user = null
    analyticsToken = ''
    ctx.analyticsToken = ''
    fetchedAt = 0
    profile = null
    running = null
    streamLive = false
    return state()
  })

  ipcMain.handle(BG.setCookie, (_e, cookie: string) => {
    p.cookie = (cookie ?? '').trim()
    ctx.cookie = p.cookie
    persist()
    log('ok', 'cookie', p.cookie ? 'enregistré' : 'effacé')
    return state()
  })

  ipcMain.handle(BG.pickExe, async (): Promise<string> => {
    const win = getWindow()
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Choisir un exécutable de jeu',
      properties: ['openFile'],
      filters: [{ name: 'Executable', extensions: ['exe'] }]
    })
    return res.canceled || !res.filePaths[0] ? '' : res.filePaths[0]
  })

  ipcMain.handle(BG.setFingerprint, async (_e, opts: { path?: string; pid?: number }): Promise<BgResult> => {
    if (!token) return { ok: false, error: 'No token' }
    try {
      const uid = userIdFromToken(token)
      const fp = await generateFingerprint(uid, opts)
      p.fingerprint = fp
      ctx.fingerprint = fp
      persist()
      log('ok', 'fingerprint', 'généré')
      emit()
      return { ok: true }
    } catch (e) {
      log('error', 'fingerprint', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BG.refreshProfile, async () => {
    await refreshProfileInner()
    return state()
  })

  ipcMain.handle(BG.gameHours, async (_e, opts: { count: number; hours: number }): Promise<BgResult> => {
    if (!token) return { ok: false, error: 'No token' }
    if (!p.cookie.trim()) return { ok: false, error: 'cookie-missing' }
    if (running) return { ok: false, error: 'busy' }
    try {
      await ensureAuth()
      running = 'game_hours'
      emit()
      const n = Math.min(Math.max(1, opts.count), games.length)
      const selected = selectGames(n)
      const hoursList = distributeHours(Math.max(0, opts.hours), selected.length)
      const hoursMap = new Map(selected.map((g, i) => [g.id, hoursList[i]]))
      log('info', 'game_hours', `${selected.length} jeux · ${opts.hours}h`)
      const build = (g: BgGame): Record<string, unknown>[] => {
        const h = Math.min(hoursMap.get(g.id) ?? 0, 24)
        if (h <= 0) return []
        return scheduleSessions(splitSessions(h)).flatMap(([start, end]) =>
          client!.buildSession(g, end - start, end)
        )
      }
      const ok = await runBatches(selected, build, 'game_hours')
      p.totalGames += ok
      p.totalHours += selected.slice(0, ok).reduce((a, g) => a + (hoursMap.get(g.id) ?? 0), 0)
      persist()
      log('ok', 'game_hours', `${ok}/${selected.length} · badges en 1–2 jours`)
      void refreshProfileInner()
      return { ok: true }
    } catch (e) {
      log('error', 'game_hours', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    } finally {
      running = null
      emit()
    }
  })

  ipcMain.handle(BG.gamesPlayed, async (_e, opts: { count: number }): Promise<BgResult> => {
    if (!token) return { ok: false, error: 'No token' }
    if (!p.cookie.trim()) return { ok: false, error: 'cookie-missing' }
    if (running) return { ok: false, error: 'busy' }
    try {
      await ensureAuth()
      running = 'games_played'
      emit()
      const n = Math.min(Math.max(1, opts.count), games.length)
      const selected = selectGames(n)
      if (!p.fingerprint) log('warn', 'fingerprint', 'non défini · crédit incertain')
      log('info', 'games_played', `${selected.length} jeux (1 min)`)
      const build = (g: BgGame): Record<string, unknown>[] => {
        const endTs = Date.now() - Math.floor(Math.random() * 30 * 86_400_000)
        return client!.buildSession(g, 60_000, endTs)
      }
      const ok = await runBatches(selected, build, 'games_played')
      p.totalGames += ok
      persist()
      log('ok', 'games_played', `${ok}/${selected.length}`)
      void refreshProfileInner()
      return { ok: true }
    } catch (e) {
      log('error', 'games_played', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    } finally {
      running = null
      emit()
    }
  })

  ipcMain.handle(
    BG.stream,
    async (_e, opts: { hours: number; live: boolean; guildId?: string; channelId?: string }): Promise<BgResult> => {
      if (!token) return { ok: false, error: 'No token' }
      if (!p.cookie.trim()) return { ok: false, error: 'cookie-missing' }
      if (running) return { ok: false, error: 'busy' }
      const totalH = Number(opts.hours)
      if (!(totalH > 0)) return { ok: false, error: 'hours must be > 0' }
      const g = opts.guildId || '0'
      const c = opts.channelId || '0'
      const totalMs = Math.floor(totalH * 3_600_000)
      try {
        await ensureAuth()
        await newSession()
        running = 'stream'
        if (opts.live) {
          streamLive = true
          emit()
          const now = Date.now()
          let st = await client!.post([client!.buildStreamJoin(now, g, c), client!.buildStreamStart(now + 200, g, c)])
          if (st !== 200 && st !== 204) {
            log('error', 'stream', `[${st}] join refusé`)
            return { ok: false, error: `join [${st}]` }
          }
          log('info', 'stream', 'live · 1 heartbeat/min')
          streamAbort = false
          let elapsed = 0
          let fails = 0
          while (elapsed < totalMs && !streamAbort) {
            await sleep(STREAM_HEARTBEAT_MS)
            if (streamAbort) break
            elapsed += STREAM_HEARTBEAT_MS
            const ts = Date.now()
            st = await client!.post([client!.buildStreamHeartbeat(STREAM_HEARTBEAT_MS, elapsed, ts, g, c)])
            if (st === 200 || st === 204) {
              fails = 0
              if (elapsed % (30 * 60_000) === 0) log('sent', 'stream', `${(elapsed / 3_600_000).toFixed(2)}h`)
            } else {
              fails++
              log('warn', 'stream', `heartbeat [${st}]`)
              if (st === 401 || st === 403) {
                try {
                  await ensureAuth(true)
                  fails = 0
                } catch (e) {
                  log('error', 'auth', (e as Error).message)
                  break
                }
              } else if (fails >= 10) {
                log('error', 'stream', '10 échecs, abandon')
                break
              }
            }
          }
          const endTs = Date.now()
          await client!.post([client!.buildStreamEnd(elapsed, endTs, g, c)])
          p.totalStreamHours += elapsed / 3_600_000
          persist()
          log('ok', 'stream', `~${(elapsed / 3_600_000).toFixed(2)}h live`)
          void refreshProfileInner()
          return { ok: true }
        }

        // backdated
        emit()
        const now = Date.now()
        const start = now - totalMs
        const events = [client!.buildStreamJoin(start, g, c), client!.buildStreamStart(start + 200, g, c)]
        let t = start
        let chunkMs = 10 * 60_000
        while (t < now) {
          const step = Math.min(chunkMs, now - t)
          t += step
          events.push(client!.buildStreamHeartbeat(step, t - start, t, g, c))
        }
        events.push(client!.buildStreamEnd(totalMs, now, g, c))
        let okCount = 0
        for (const grp of chunk(events, BATCH_SIZE)) {
          const st = await client!.post(grp)
          if (st === 200 || st === 204) okCount += grp.length
          await sleep(BATCH_DELAY)
        }
        p.totalStreamHours += totalH
        persist()
        log('ok', 'stream', `~${totalH}h (backdated, ${okCount} events)`)
        void refreshProfileInner()
        return { ok: true }
      } catch (e) {
        log('error', 'stream', (e as Error).message)
        return { ok: false, error: (e as Error).message }
      } finally {
        running = null
        streamLive = false
        emit()
      }
    }
  )

  ipcMain.handle(BG.stopStream, () => {
    streamAbort = true
  })

  ipcMain.handle(BG.importState, (_e, data: BgImport) => {
    if (!data || typeof data !== 'object') return { ok: false, error: 'invalid-file' }
    let changed = 0
    if (typeof data.cookie === 'string' && data.cookie.trim()) {
      p.cookie = data.cookie.trim()
      ctx.cookie = p.cookie
      changed++
    }
    if (typeof data.fingerprint === 'string' && data.fingerprint.length >= 40) {
      p.fingerprint = data.fingerprint
      ctx.fingerprint = data.fingerprint
      changed++
    }
    if (Array.isArray(data.used_games)) {
      const ids = data.used_games.filter((x): x is string => typeof x === 'string')
      p.usedGames = Array.from(new Set([...p.usedGames, ...ids]))
      changed++
    }
    if (typeof data.total_games_claimed === 'number') p.totalGames = Math.max(p.totalGames, data.total_games_claimed)
    if (typeof data.total_hours_claimed === 'number') p.totalHours = Math.max(p.totalHours, data.total_hours_claimed)
    if (typeof data.total_stream_hours_claimed === 'number')
      p.totalStreamHours = Math.max(p.totalStreamHours, data.total_stream_hours_claimed)
    persist()
    log('ok', 'import', `${changed} champ(s) importé(s)`)
    return { ok: true, state: state() }
  })

  ipcMain.handle(BG.clear, () => {
    streamAbort = true
    token = ''
    user = null
    analyticsToken = ''
    profile = null
    Object.assign(p, defaults())
    Object.assign(ctx, { token: '', cookie: '', fingerprint: '', analyticsToken: '', superProps: '', heartbeatSession: '', launchSignature: '' })
    persist()
    logs = []
    log('ok', 'effacé', 'token, cookie, empreinte retirés')
    return state()
  })

  return () => {
    streamAbort = true
    ipcMain.removeHandler(BG.getState)
    ipcMain.removeHandler(BG.useToken)
    ipcMain.removeHandler(BG.forget)
    ipcMain.removeHandler(BG.setCookie)
    ipcMain.removeHandler(BG.pickExe)
    ipcMain.removeHandler(BG.setFingerprint)
    ipcMain.removeHandler(BG.refreshProfile)
    ipcMain.removeHandler(BG.gameHours)
    ipcMain.removeHandler(BG.gamesPlayed)
    ipcMain.removeHandler(BG.stream)
    ipcMain.removeHandler(BG.stopStream)
    ipcMain.removeHandler(BG.importState)
    ipcMain.removeHandler(BG.clear)
  }
}
