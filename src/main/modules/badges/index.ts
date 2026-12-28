import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BG, type BgAccount, type BgImport, type BgLog, type BgLogLevel, type BgPresence, type BgResult, type BgRunning, type BgState } from '@shared/badges'
import { notifyLog } from '../notifications'
import { revealEntry, revealEntrySecret, setEntrySecret } from '../../vault'
import { loadGames, type BgGame } from './catalog'
import { fetchProfile } from './profile'
import { startPresenceGateway, type PresenceGateway } from './gateway'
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
// Live Idle: genuine real-time heartbeats, 5 minutes apart, like the Discord
// desktop client; rotate the auto-picked games every 12 hours (each new game
// also counts toward Game Variety); Discord shows at most 5 running games.
const LIVE_HEARTBEAT_MS = 5 * 60_000
const LIVE_ROTATE_MS = 12 * 3600_000
const IDLE_MAX_GAMES = 5

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const rid = (): string => Math.random().toString(36).slice(2)

// Per-account farming counters. Game Variety / play-time history belong to a
// Discord account, so each connected account keeps its own record (one
// account's used games never bleed into another's picks).
interface AcctRec {
  usedGames: string[]
  totalGames: number
  totalHours: number
  totalStreamHours: number
}

// Persisted state. `accounts` is keyed by accountId (a vault entry id, or
// `raw:<userId>` for a pasted token). `propsCache` is device/client metadata,
// account-agnostic, so it stays shared. `legacy` holds the counters from the
// pre-multi-account single file, adopted once by the first account that
// connects without its own record.
interface Persisted {
  accounts: Record<string, AcctRec>
  propsCache: Record<string, unknown> | null
  propsCachedAt: number
  legacy?: AcctRec | null
}

const blankRec = (): AcctRec => ({ usedGames: [], totalGames: 0, totalHours: 0, totalStreamHours: 0 })

function defaults(): Persisted {
  return { accounts: {}, propsCache: null, propsCachedAt: 0, legacy: null }
}

// Everything that belongs to ONE connected account. Several of these run at
// once; the page shows the one named by `currentId`, the rest keep farming in
// the background (stream loops, Live Idle heartbeats, gateway presence).
interface Session {
  id: string
  // The vault entry backing this account, or null for a raw pasted token
  // (which has no place to persist its cookie/fingerprint beyond this session).
  vaultId: string | null
  token: string
  user: string | null
  sessCookie: string
  sessFingerprint: string
  analyticsToken: string
  fetchedAt: number
  logs: BgLog[]
  running: BgRunning
  streamLive: boolean
  streamAbort: boolean
  profile: BgState['profile']
  presence: BgPresence | null
  gateway: PresenceGateway | null
  liveIdle: BgState['liveIdle']
  idleTimer: ReturnType<typeof setInterval> | null
  idleStartedAt: number
  idleLastBeatAt: number
  idleRotateAt: number
  idlePinned: boolean
  idleGames: BgGame[]
  idleSessions: Map<string, string>
  ctx: ScienceCtx
  client: ScienceClient | null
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
      const raw = JSON.parse(readFileSync(statePath, 'utf8')) as Record<string, unknown>
      if (raw && typeof raw === 'object' && raw['accounts']) {
        return { ...defaults(), ...(raw as Partial<Persisted>) }
      }
      // Pre-multi-account flat file: keep device props, move the counters into a
      // legacy bucket the first connected account adopts.
      if (raw && typeof raw === 'object' && ('usedGames' in raw || 'totalGames' in raw)) {
        return {
          accounts: {},
          propsCache: (raw['propsCache'] as Record<string, unknown> | null) ?? null,
          propsCachedAt: typeof raw['propsCachedAt'] === 'number' ? (raw['propsCachedAt'] as number) : 0,
          legacy: {
            usedGames: Array.isArray(raw['usedGames']) ? (raw['usedGames'] as string[]) : [],
            totalGames: typeof raw['totalGames'] === 'number' ? (raw['totalGames'] as number) : 0,
            totalHours: typeof raw['totalHours'] === 'number' ? (raw['totalHours'] as number) : 0,
            totalStreamHours:
              typeof raw['totalStreamHours'] === 'number' ? (raw['totalStreamHours'] as number) : 0
          }
        }
      }
      return defaults()
    } catch {
      return defaults()
    }
  }

  const p = loadPersisted()

  // Shared, account-agnostic game catalogue (loaded once on first connect).
  let games: BgGame[] = []

  // Connected accounts, keyed by accountId, and the one the page is showing.
  const sessions = new Map<string, Session>()
  let currentId: string | null = null

  const cur = (): Session | null => (currentId ? sessions.get(currentId) ?? null : null)

  // The per-account record, created on first use; the first account to need one
  // adopts any legacy counters from the old single-account file.
  const recOf = (id: string): AcctRec => {
    let r = p.accounts[id]
    if (!r) {
      if (p.legacy) {
        r = p.legacy
        p.legacy = null
      } else {
        r = blankRec()
      }
      p.accounts[id] = r
      persist()
    }
    return r
  }

  const newBlankSession = (id: string, vaultId: string | null): Session => ({
    id,
    vaultId,
    token: '',
    user: null,
    sessCookie: '',
    sessFingerprint: '',
    analyticsToken: '',
    fetchedAt: 0,
    logs: [],
    running: null,
    streamLive: false,
    streamAbort: false,
    profile: null,
    presence: null,
    gateway: null,
    liveIdle: { active: false, games: [], startedAt: null, accruedHours: 0, beats: 0 },
    idleTimer: null,
    idleStartedAt: 0,
    idleLastBeatAt: 0,
    idleRotateAt: 0,
    idlePinned: false,
    idleGames: [],
    idleSessions: new Map(),
    ctx: {
      token: '',
      cookie: '',
      fingerprint: '',
      analyticsToken: '',
      superProps: '',
      heartbeatSession: '',
      launchSignature: ''
    },
    client: null
  })

  // Persist a device secret onto the connected account's vault entry (auto-link).
  const bindSecret = (se: Session, kind: 'cookie' | 'fingerprint', value: string): void => {
    if (se.vaultId) setEntrySecret(se.vaultId, kind, value)
  }

  // ----------------------------------------------------------------- state
  const accountsList = (): BgAccount[] =>
    Array.from(sessions.values()).map((se) => ({
      id: se.id,
      user: se.user,
      running: se.running,
      streamLive: se.streamLive,
      idleActive: se.liveIdle.active
    }))

  const state = (): BgState => {
    const se = cur()
    const rec = se ? recOf(se.id) : null
    return {
      hasToken: !!se?.token,
      user: se?.user ?? null,
      hasCookie: !!se?.sessCookie.trim(),
      hasFingerprint: !!se?.sessFingerprint,
      gamesLoaded: games.length,
      authReady: !!se?.analyticsToken,
      running: se?.running ?? null,
      streamLive: se?.streamLive ?? false,
      liveIdle: se?.liveIdle ?? { active: false, games: [], startedAt: null, accruedHours: 0, beats: 0 },
      totals: {
        games: rec?.totalGames ?? 0,
        hours: rec?.totalHours ?? 0,
        streamHours: rec?.totalStreamHours ?? 0
      },
      profile: se?.profile ?? null,
      presence: se?.presence ?? null,
      logs: (se?.logs ?? []).slice(-300),
      accounts: accountsList(),
      currentId
    }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(BG.event, state())
  }
  const log = (se: Session, level: BgLogLevel, target: string, msg: string): void => {
    se.logs.push({ ts: Date.now(), level, target, msg })
      notifyLog('badges', level, msg, [se.profile?.username, target].filter(Boolean).join(' · ') || null, `${se.id}|${target}`)
    if (se.logs.length > 400) se.logs = se.logs.slice(-300)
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
  const newSession = async (se: Session): Promise<void> => {
    const props = await cachedProps()
    se.ctx.heartbeatSession = rid() + '-' + rid()
    se.ctx.launchSignature = rid() + '-' + rid()
    se.ctx.superProps = buildSuperProps(props, se.ctx.launchSignature, se.ctx.heartbeatSession)
    se.ctx.token = se.token
    se.ctx.cookie = se.sessCookie
    se.ctx.fingerprint = se.sessFingerprint
    se.client = new ScienceClient(se.ctx)
  }

  const ensureAuth = async (se: Session, force = false): Promise<void> => {
    const stale = !se.analyticsToken || Date.now() - se.fetchedAt > AUTH_MAX_AGE
    if (!force && !stale) return
    await newSession(se)
    se.analyticsToken = await readAnalyticsToken(se.token, se.ctx.superProps)
    se.ctx.analyticsToken = se.analyticsToken
    se.fetchedAt = Date.now()
  }

  const selectGames = (se: Session, count: number): BgGame[] => {
    const rec = recOf(se.id)
    const avail = new Set(games.map((g) => g.id))
    const unused = games.filter((g) => !rec.usedGames.includes(g.id)).map((g) => g.id)
    // light shuffle for variety
    for (let i = unused.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[unused[i], unused[j]] = [unused[j], unused[i]]
    }
    const used = rec.usedGames.filter((id) => avail.has(id))
    let sel: string[]
    if (unused.length >= count) sel = unused.slice(0, count)
    else sel = [...unused, ...used.slice(0, count - unused.length)]
    rec.usedGames = [...rec.usedGames.filter((id) => !sel.includes(id)), ...sel]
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
    se: Session,
    selected: BgGame[],
    build: (g: BgGame) => Record<string, unknown>[],
    label: string
  ): Promise<number> => {
    let sent = 0
    const chunks = chunk(selected, BATCH_SIZE)
    for (let i = 0; i < chunks.length; i++) {
      const events = chunks[i].flatMap(build)
      if (!events.length) continue
      let status = se.client ? await se.client.post(events) : 0
      if ((status === 401 || status === 403) && se.token) {
        try {
          await ensureAuth(se, true)
          status = se.client ? await se.client.post(events) : 0
          log(se, 'info', 'auth', 'token rafraîchi')
        } catch (e) {
          log(se, 'error', 'auth', (e as Error).message)
        }
      }
      if (status === 200 || status === 204) {
        sent += chunks[i].length
        log(se, 'sent', label, `${sent}/${selected.length}`)
      } else {
        log(se, 'warn', label, `[${status}] lot ${i + 1}`)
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

  // Load the connected account's device secrets: from its vault entry when it is
  // a saved account, otherwise start clean (a raw token has no bound identity).
  const loadSecretsFor = (se: Session, vaultId: string | null): void => {
    se.vaultId = vaultId
    if (vaultId) {
      se.sessCookie = revealEntrySecret(vaultId, 'cookie') ?? ''
      se.sessFingerprint = revealEntrySecret(vaultId, 'fingerprint') ?? ''
    } else {
      se.sessCookie = ''
      se.sessFingerprint = ''
    }
    se.ctx.cookie = se.sessCookie
    se.ctx.fingerprint = se.sessFingerprint
  }

  const refreshProfileInner = async (se: Session): Promise<void> => {
    if (!se.token) return
    try {
      se.profile = await fetchProfile(se.token, se.ctx.superProps)
      emit()
    } catch {
      /* non-fatal */
    }
  }

  const stopGateway = (se: Session): void => {
    se.gateway?.stop()
    se.gateway = null
    se.presence = null
  }

  // Live presence (status / custom status / activity) only exists over the
  // gateway; the REST profile can't carry it. Start a read-only link.
  const startGateway = (se: Session): void => {
    stopGateway(se)
    if (!se.token || !se.ctx.superProps) return
    se.presence = { status: 'offline', customStatus: null, customEmoji: null, activity: null, link: 'connecting' }
    se.gateway = startPresenceGateway(se.token, se.ctx.superProps, (pr) => {
      se.presence = pr
      emit()
    })
  }

  // ---- Live Idle engine -----------------------------------------------------
  // Push the current idle games as this account's live "Playing" presence.
  const broadcastIdle = (se: Session): void => {
    if (!se.gateway) return
    const now = Date.now()
    se.gateway.setActivities(
      se.idleGames.map((g) => ({
        name: g.name,
        type: 0,
        application_id: g.id,
        timestamps: { start: se.idleStartedAt || now }
      }))
    )
  }

  // One live heartbeat per active game (real timestamps, accrues at 1x).
  const beatIdle = async (se: Session, opts: { initial?: boolean; final?: boolean } = {}): Promise<void> => {
    if (!se.client || !se.idleGames.length) return
    const now = Date.now()
    const delta = opts.initial ? 0 : Math.max(0, now - se.idleLastBeatAt)
    const events: Record<string, unknown>[] = []
    for (const g of se.idleGames) {
      const sid = se.idleSessions.get(g.id) ?? rid() + '-' + rid()
      se.idleSessions.set(g.id, sid)
      if (opts.initial) events.push(se.client.buildLaunch(g, now))
      events.push(se.client.buildHeartbeat(g, delta, sid, !!opts.initial, !!opts.final, now))
    }
    let status = await se.client.post(events)
    if ((status === 401 || status === 403) && se.token) {
      try {
        await ensureAuth(se, true)
        status = se.client ? await se.client.post(events) : 0
      } catch (e) {
        log(se, 'error', 'auth', (e as Error).message)
      }
    }
    if (status === 200 || status === 204) {
      // Concurrent games dedupe to 1x wall-clock, so credit wall time, not sum.
      if (!opts.initial && delta > 0) {
        recOf(se.id).totalHours += delta / 3_600_000
        persist()
      }
      se.idleLastBeatAt = now
      se.liveIdle = {
        active: true,
        games: se.idleGames.map((g) => ({ id: g.id, name: g.name })),
        startedAt: se.idleStartedAt,
        accruedHours: (now - se.idleStartedAt) / 3_600_000,
        beats: se.liveIdle.beats + 1
      }
      if (!opts.initial && !opts.final) log(se, 'sent', 'live_idle', `${se.liveIdle.accruedHours.toFixed(2)}h`)
      emit()
    } else {
      log(se, 'warn', 'live_idle', `heartbeat [${status}]`)
    }
  }

  const pickIdleGames = (count: number): BgGame[] => {
    const n = Math.min(Math.max(1, count), IDLE_MAX_GAMES, games.length)
    // Shuffle the whole catalogue so variety builds over rotations.
    const pool = [...games]
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
    return pool.slice(0, n)
  }

  const stopIdle = async (se: Session, silent = false): Promise<void> => {
    if (se.idleTimer) {
      clearInterval(se.idleTimer)
      se.idleTimer = null
    }
    if (se.idleGames.length && se.client) {
      try {
        await beatIdle(se, { final: true })
      } catch {
        /* best-effort final beat */
      }
    }
    se.gateway?.setActivities([])
    const total = se.idleGames.length ? (Date.now() - se.idleStartedAt) / 3_600_000 : 0
    se.idleGames = []
    se.idleSessions.clear()
    se.liveIdle = { active: false, games: [], startedAt: null, accruedHours: 0, beats: 0 }
    if (se.running === 'live_idle') se.running = null
    if (!silent) log(se, 'ok', 'live_idle', `arrêté · ~${total.toFixed(2)}h cette session`)
    emit()
  }

  // Stop a session's loops and drop it; move the shown account to another one.
  const dropSession = (se: Session): void => {
    se.streamAbort = true
    if (se.idleTimer) {
      clearInterval(se.idleTimer)
      se.idleTimer = null
    }
    stopGateway(se)
    sessions.delete(se.id)
    if (currentId === se.id) currentId = sessions.keys().next().value ?? null
  }

  // ------------------------------------------------------------- handlers
  ipcMain.handle(BG.getState, () => state())

  ipcMain.handle(BG.useToken, async (_e, opts: { vaultId?: string; token?: string }): Promise<BgResult> => {
    const t = resolveToken(opts)
    if (!t) return { ok: false, error: 'No token provided' }
    const id = opts.vaultId ? opts.vaultId : 'raw:' + (userIdFromToken(t) || 'unknown')
    let se = sessions.get(id)
    const fresh = !se
    if (!se) {
      se = newBlankSession(id, opts.vaultId ?? null)
      sessions.set(id, se)
    }
    const prevToken = se.token
    se.token = t
    se.ctx.token = t
    // Bind this session to the account's own cookie + fingerprint.
    loadSecretsFor(se, opts.vaultId ?? null)
    currentId = id
    try {
      if (!games.length) {
        log(se, 'info', 'games', 'chargement du catalogue…')
        games = await loadGames()
        log(se, games.length ? 'ok' : 'error', 'games', `${games.length} jeux`)
      }
      await ensureAuth(se, true)
      se.user = userIdFromToken(t) || null
      log(se, 'ok', 'auth', 'prêt')
      void refreshProfileInner(se)
      startGateway(se)
      if (se.profile?.username) se.user = se.profile.username
      emit()
      return { ok: true, user: se.user ?? undefined }
    } catch (e) {
      // Keep a previously working token: running loops still use it.
      se.token = prevToken
      se.ctx.token = prevToken
      // A brand-new session that never got off the ground: drop it so it does
      // not linger as a dead tab.
      if (fresh && !se.analyticsToken && !se.streamLive && se.running == null && !se.liveIdle.active) {
        sessions.delete(id)
        if (currentId === id) currentId = sessions.keys().next().value ?? null
      }
      emit()
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BG.setAccount, (_e, id: string) => {
    if (sessions.has(String(id))) currentId = String(id)
    emit()
    return state()
  })

  ipcMain.handle(BG.forget, () => {
    const se = cur()
    if (se) dropSession(se)
    emit()
    return state()
  })

  ipcMain.handle(BG.setCookie, (_e, cookie: string) => {
    const se = cur()
    if (!se) return state()
    se.sessCookie = (cookie ?? '').trim()
    se.ctx.cookie = se.sessCookie
    bindSecret(se, 'cookie', se.sessCookie)
    log(se, 'ok', 'cookie', se.sessCookie ? 'enregistré' : 'effacé')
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
    const se = cur()
    if (!se || !se.token) return { ok: false, error: 'No token' }
    try {
      const uid = userIdFromToken(se.token)
      const fp = await generateFingerprint(uid, opts)
      se.sessFingerprint = fp
      se.ctx.fingerprint = fp
      bindSecret(se, 'fingerprint', fp)
      log(se, 'ok', 'fingerprint', 'généré')
      emit()
      return { ok: true }
    } catch (e) {
      log(se, 'error', 'fingerprint', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BG.refreshProfile, async () => {
    const se = cur()
    if (se) await refreshProfileInner(se)
    return state()
  })

  ipcMain.handle(BG.gameHours, async (_e, opts: { count: number; hours: number }): Promise<BgResult> => {
    const se = cur()
    if (!se || !se.token) return { ok: false, error: 'No token' }
    if (!se.sessCookie.trim()) return { ok: false, error: 'cookie-missing' }
    if (se.running) return { ok: false, error: 'busy' }
    try {
      await ensureAuth(se)
      se.running = 'game_hours'
      emit()
      const n = Math.min(Math.max(1, opts.count), games.length)
      const selected = selectGames(se, n)
      const hoursList = distributeHours(Math.max(0, opts.hours), selected.length)
      const hoursMap = new Map(selected.map((g, i) => [g.id, hoursList[i]]))
      log(se, 'info', 'game_hours', `${selected.length} jeux · ${opts.hours}h`)
      const build = (g: BgGame): Record<string, unknown>[] => {
        const h = Math.min(hoursMap.get(g.id) ?? 0, 24)
        if (h <= 0) return []
        return scheduleSessions(splitSessions(h)).flatMap(([start, end]) =>
          se.client!.buildSession(g, end - start, end)
        )
      }
      const ok = await runBatches(se, selected, build, 'game_hours')
      const rec = recOf(se.id)
      rec.totalGames += ok
      rec.totalHours += selected.slice(0, ok).reduce((a, g) => a + (hoursMap.get(g.id) ?? 0), 0)
      persist()
      log(se, 'ok', 'game_hours', `${ok}/${selected.length} · badges en 1-2 jours`)
      void refreshProfileInner(se)
      return { ok: true }
    } catch (e) {
      log(se, 'error', 'game_hours', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    } finally {
      se.running = null
      emit()
    }
  })

  ipcMain.handle(BG.gamesPlayed, async (_e, opts: { count: number }): Promise<BgResult> => {
    const se = cur()
    if (!se || !se.token) return { ok: false, error: 'No token' }
    if (!se.sessCookie.trim()) return { ok: false, error: 'cookie-missing' }
    if (se.running) return { ok: false, error: 'busy' }
    try {
      await ensureAuth(se)
      se.running = 'games_played'
      emit()
      const n = Math.min(Math.max(1, opts.count), games.length)
      const selected = selectGames(se, n)
      if (!se.sessFingerprint) log(se, 'warn', 'fingerprint', 'non défini · crédit incertain')
      log(se, 'info', 'games_played', `${selected.length} jeux (1 min)`)
      const build = (g: BgGame): Record<string, unknown>[] => {
        const endTs = Date.now() - Math.floor(Math.random() * 30 * 86_400_000)
        return se.client!.buildSession(g, 60_000, endTs)
      }
      const ok = await runBatches(se, selected, build, 'games_played')
      recOf(se.id).totalGames += ok
      persist()
      log(se, 'ok', 'games_played', `${ok}/${selected.length}`)
      void refreshProfileInner(se)
      return { ok: true }
    } catch (e) {
      log(se, 'error', 'games_played', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    } finally {
      se.running = null
      emit()
    }
  })

  ipcMain.handle(
    BG.stream,
    async (_e, opts: { hours: number; live: boolean; guildId?: string; channelId?: string }): Promise<BgResult> => {
      const se = cur()
      if (!se || !se.token) return { ok: false, error: 'No token' }
      if (!se.sessCookie.trim()) return { ok: false, error: 'cookie-missing' }
      if (se.running) return { ok: false, error: 'busy' }
      const totalH = Number(opts.hours)
      if (!(totalH > 0)) return { ok: false, error: 'hours must be > 0' }
      const g = opts.guildId || '0'
      const c = opts.channelId || '0'
      const totalMs = Math.floor(totalH * 3_600_000)
      try {
        se.streamAbort = false // before any await: a Stop during the join must stick
        await ensureAuth(se)
        await newSession(se)
        se.running = 'stream'
        if (opts.live) {
          se.streamLive = true
          emit()
          const now = Date.now()
          let st = await se.client!.post([se.client!.buildStreamJoin(now, g, c), se.client!.buildStreamStart(now + 200, g, c)])
          if (st !== 200 && st !== 204) {
            log(se, 'error', 'stream', `[${st}] join refusé`)
            return { ok: false, error: `join [${st}]` }
          }
          log(se, 'info', 'stream', 'live · 1 heartbeat/min')
          let elapsed = 0
          let fails = 0
          while (elapsed < totalMs && !se.streamAbort) {
            await sleep(STREAM_HEARTBEAT_MS)
            if (se.streamAbort) break
            elapsed += STREAM_HEARTBEAT_MS
            const ts = Date.now()
            st = await se.client!.post([se.client!.buildStreamHeartbeat(STREAM_HEARTBEAT_MS, elapsed, ts, g, c)])
            if (st === 200 || st === 204) {
              fails = 0
              if (elapsed % (30 * 60_000) === 0) log(se, 'sent', 'stream', `${(elapsed / 3_600_000).toFixed(2)}h`)
            } else {
              fails++
              log(se, 'warn', 'stream', `heartbeat [${st}]`)
              if (st === 401 || st === 403) {
                try {
                  await ensureAuth(se, true)
                  fails = 0
                } catch (e) {
                  log(se, 'error', 'auth', (e as Error).message)
                  break
                }
              } else if (fails >= 10) {
                log(se, 'error', 'stream', '10 échecs, abandon')
                break
              }
            }
          }
          const endTs = Date.now()
          await se.client!.post([se.client!.buildStreamEnd(elapsed, endTs, g, c)])
          recOf(se.id).totalStreamHours += elapsed / 3_600_000
          persist()
          log(se, 'ok', 'stream', `~${(elapsed / 3_600_000).toFixed(2)}h live`)
          void refreshProfileInner(se)
          return { ok: true }
        }

        // backdated
        emit()
        const now = Date.now()
        const start = now - totalMs
        const events = [se.client!.buildStreamJoin(start, g, c), se.client!.buildStreamStart(start + 200, g, c)]
        let t = start
        const chunkMs = 10 * 60_000
        while (t < now) {
          const step = Math.min(chunkMs, now - t)
          t += step
          events.push(se.client!.buildStreamHeartbeat(step, t - start, t, g, c))
        }
        events.push(se.client!.buildStreamEnd(totalMs, now, g, c))
        let okCount = 0
        for (const grp of chunk(events, BATCH_SIZE)) {
          let st = await se.client!.post(grp)
          if ((st === 401 || st === 403) && se.token) {
            await ensureAuth(se, true)
            st = await se.client!.post(grp)
          }
          if (st === 200 || st === 204) okCount += grp.length
          else log(se, 'warn', 'stream', `lot [${st}]`)
          await sleep(BATCH_DELAY)
        }
        if (!okCount) throw new Error('aucun événement accepté')
        recOf(se.id).totalStreamHours += totalH
        persist()
        log(se, 'ok', 'stream', `~${totalH}h (backdated, ${okCount} events)`)
        void refreshProfileInner(se)
        return { ok: true }
      } catch (e) {
        log(se, 'error', 'stream', (e as Error).message)
        return { ok: false, error: (e as Error).message }
      } finally {
        se.running = null
        se.streamLive = false
        emit()
      }
    }
  )

  ipcMain.handle(BG.stopStream, () => {
    const se = cur()
    if (se) se.streamAbort = true
  })

  ipcMain.handle(BG.liveIdleStart, async (_e, opts: { count?: number; gameIds?: string[] }): Promise<BgResult> => {
    const se = cur()
    if (!se || !se.token) return { ok: false, error: 'No token' }
    if (!se.sessCookie.trim()) return { ok: false, error: 'cookie-missing' }
    if (se.running && se.running !== 'live_idle') return { ok: false, error: 'busy' }
    if (se.liveIdle.active) return { ok: false, error: 'already-idling' }
    try {
      await ensureAuth(se)
      await newSession(se)
      const byId = new Map(games.map((g) => [g.id, g]))
      const pinned = (opts.gameIds ?? []).map((id) => byId.get(id)).filter((g): g is BgGame => !!g).slice(0, IDLE_MAX_GAMES)
      se.idlePinned = pinned.length > 0
      se.idleGames = se.idlePinned ? pinned : pickIdleGames(opts.count ?? 3)
      if (!se.idleGames.length) return { ok: false, error: 'no-games' }
      se.idleStartedAt = Date.now()
      se.idleLastBeatAt = se.idleStartedAt
      se.idleRotateAt = se.idleStartedAt
      se.idleSessions.clear()
      se.running = 'live_idle'
      se.liveIdle = {
        active: true,
        games: se.idleGames.map((g) => ({ id: g.id, name: g.name })),
        startedAt: se.idleStartedAt,
        accruedHours: 0,
        beats: 0
      }
      // mark these games as used (variety), so later auto-picks move on.
      const rec = recOf(se.id)
      rec.usedGames = Array.from(new Set([...rec.usedGames, ...se.idleGames.map((g) => g.id)]))
      rec.totalGames = Math.max(rec.totalGames, rec.usedGames.length)
      persist()
      broadcastIdle(se)
      log(se, 'info', 'live_idle', `démarré · ${se.idleGames.map((g) => g.name).join(', ')}`)
      emit()
      // initial launch + heartbeat, then a genuine beat every 5 minutes.
      const startedAt = se.idleStartedAt
      await beatIdle(se, { initial: true })
      // Restarted during the first beat: the newer start owns the state and timer.
      if (se.running === 'live_idle' && se.idleStartedAt !== startedAt) return { ok: true }
      // Stopped or forgotten during the first beat: don't arm an orphan timer.
      if (sessions.get(se.id) !== se || se.running !== 'live_idle') {
        se.liveIdle = { active: false, games: [], startedAt: null, accruedHours: 0, beats: 0 }
        emit()
        return { ok: true }
      }
      se.idleTimer = setInterval(() => {
        void (async () => {
          const now = Date.now()
          // Rotate auto-picked games every 12h (fresh titles grow Variety).
          if (!se.idlePinned && now - se.idleRotateAt >= LIVE_ROTATE_MS) {
            await beatIdle(se, { final: true }).catch(() => undefined)
            se.idleGames = pickIdleGames(se.idleGames.length)
            se.idleSessions.clear()
            se.idleRotateAt = now
            const r2 = recOf(se.id)
            r2.usedGames = Array.from(new Set([...r2.usedGames, ...se.idleGames.map((g) => g.id)]))
            r2.totalGames = Math.max(r2.totalGames, r2.usedGames.length)
            persist()
            broadcastIdle(se)
            await beatIdle(se, { initial: true }).catch(() => undefined)
            log(se, 'info', 'live_idle', `rotation · ${se.idleGames.map((g) => g.name).join(', ')}`)
          } else {
            await beatIdle(se).catch(() => undefined)
          }
        })()
      }, LIVE_HEARTBEAT_MS)
      return { ok: true }
    } catch (e) {
      se.running = null
      se.gateway?.setActivities([])
      se.idleGames = []
      se.liveIdle = { active: false, games: [], startedAt: null, accruedHours: 0, beats: 0 }
      log(se, 'error', 'live_idle', (e as Error).message)
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(BG.liveIdleStop, async (): Promise<BgState> => {
    const se = cur()
    if (se) {
      await stopIdle(se)
      void refreshProfileInner(se)
    }
    return state()
  })

  ipcMain.handle(BG.importState, (_e, data: BgImport) => {
    const se = cur()
    if (!se) return { ok: false, error: 'no-account' }
    if (!data || typeof data !== 'object') return { ok: false, error: 'invalid-file' }
    const rec = recOf(se.id)
    let changed = 0
    if (typeof data.cookie === 'string' && data.cookie.trim()) {
      se.sessCookie = data.cookie.trim()
      se.ctx.cookie = se.sessCookie
      bindSecret(se, 'cookie', se.sessCookie)
      changed++
    }
    if (typeof data.fingerprint === 'string' && data.fingerprint.length >= 40) {
      se.sessFingerprint = data.fingerprint
      se.ctx.fingerprint = se.sessFingerprint
      bindSecret(se, 'fingerprint', se.sessFingerprint)
      changed++
    }
    if (Array.isArray(data.used_games)) {
      const ids = data.used_games.filter((x): x is string => typeof x === 'string')
      rec.usedGames = Array.from(new Set([...rec.usedGames, ...ids]))
      changed++
    }
    if (typeof data.total_games_claimed === 'number') rec.totalGames = Math.max(rec.totalGames, data.total_games_claimed)
    if (typeof data.total_hours_claimed === 'number') rec.totalHours = Math.max(rec.totalHours, data.total_hours_claimed)
    if (typeof data.total_stream_hours_claimed === 'number')
      rec.totalStreamHours = Math.max(rec.totalStreamHours, data.total_stream_hours_claimed)
    persist()
    log(se, 'ok', 'import', `${changed} champ(s) importé(s)`)
    return { ok: true, state: state() }
  })

  ipcMain.handle(BG.clear, () => {
    const se = cur()
    if (se) {
      // Clear this account's bound secrets and farming history, then drop it.
      if (se.vaultId) {
        setEntrySecret(se.vaultId, 'cookie', '')
        setEntrySecret(se.vaultId, 'fingerprint', '')
      }
      delete p.accounts[se.id]
      persist()
      dropSession(se)
      log(se, 'ok', 'effacé', 'token, cookie, empreinte retirés')
    }
    emit()
    return state()
  })

  return () => {
    for (const se of sessions.values()) {
      se.streamAbort = true
      if (se.idleTimer) {
        clearInterval(se.idleTimer)
        se.idleTimer = null
      }
      stopGateway(se)
    }
    sessions.clear()
    ipcMain.removeHandler(BG.getState)
    ipcMain.removeHandler(BG.useToken)
    ipcMain.removeHandler(BG.setAccount)
    ipcMain.removeHandler(BG.forget)
    ipcMain.removeHandler(BG.setCookie)
    ipcMain.removeHandler(BG.pickExe)
    ipcMain.removeHandler(BG.setFingerprint)
    ipcMain.removeHandler(BG.refreshProfile)
    ipcMain.removeHandler(BG.gameHours)
    ipcMain.removeHandler(BG.gamesPlayed)
    ipcMain.removeHandler(BG.stream)
    ipcMain.removeHandler(BG.stopStream)
    ipcMain.removeHandler(BG.liveIdleStart)
    ipcMain.removeHandler(BG.liveIdleStop)
    ipcMain.removeHandler(BG.importState)
    ipcMain.removeHandler(BG.clear)
  }
}
