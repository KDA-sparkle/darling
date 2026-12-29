import { app, BrowserWindow, ipcMain, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TOKEN, type CapturedUser, type TokenResult, type TokenScanResult } from '@shared/token'
import { USER_AGENT } from './discord/clientIdentity'
import { classifyError, classifyResponse, verdictText, type Verdict } from './auth/classify'
import { USER_TOKEN_RE, userIdFromToken } from './auth/tokenShape'
import { guarded } from './auth/sender'
import { authEvent, newCorr, verdictFields } from './auth/diagnostics'
import { fp, uaHash } from './auth/fingerprint'

const DISCORD_LOGIN = 'https://discord.com/login'
// The login and refresh windows present the SAME user-agent as every API call
// of the app (the Discord desktop client's). Cloudflare binds cf_clearance to
// the UA it was issued under: a cookie harvested under a different browser UA
// is worthless once replayed with the desktop UA.
const SESSION_UA = USER_AGENT
const IDENTIFY_TIMEOUT_MS = 10000
// Pause entre deux vérifications du scan local, pour ne pas enchaîner les
// requêtes sur /users/@me.
const SCAN_DELAY_MS = 250

export interface RawLocalToken {
  token: string
  origin: string
}
interface LocalImporter {
  scanLocalTokens: () => Promise<RawLocalToken[]> | RawLocalToken[]
}

// The optional, repo-excluded local-import module. Loaded via a runtime require
// the bundler cannot see, so the build succeeds whether or not the file exists.
function loadLocalImporter(): LocalImporter | null {
  const candidates = [
    join(__dirname, 'token-local-import.cjs'),
    join(app.getAppPath(), 'token-local-import.cjs'),
    join(process.cwd(), 'token-local-import.cjs')
  ]
  for (const path of candidates) {
    try {
      if (!existsSync(path)) continue
      const req = (0, eval)('require') as NodeRequire
      const mod = req(path) as LocalImporter
      if (mod && typeof mod.scanLocalTokens === 'function') return mod
    } catch {
      /* try next candidate */
    }
  }
  return null
}

type Identity = Omit<CapturedUser, 'source' | 'origin'>
export interface IdentifyResult {
  verdict: Verdict
  /** Statut HTTP, null quand la requête n'a pas abouti (réseau, délai). */
  status: number | null
  discordCode: string | null
  retryAfterMs: number | null
  /** Le compte, seulement quand verdict.kind === 'OK'. */
  user: Identity | null
}

// Resolve the account behind a token (also the implicit validity check). Only a
// 401 means the token is refused: a 429, a 5xx, a Cloudflare 403 or a timeout
// say nothing about the token itself, so they come back with their own verdict.
// Every verdict is logged, with the token's fingerprint only.
export async function identify(token: string, corr: string = newCorr(), accountId: string | null = null): Promise<IdentifyResult> {
  let res: IdentifyResult
  try {
    const r = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: token, 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(IDENTIFY_TIMEOUT_MS)
    })
    if (r.ok) {
      const u = (await r.json()) as { id?: string; username?: string; avatar?: string | null }
      res = {
        verdict: { kind: 'OK' },
        status: r.status,
        discordCode: null,
        retryAfterMs: null,
        user: { token, username: u.username ?? null, userId: u.id ?? null, avatar: u.avatar ?? null }
      }
    } else {
      const verdict = await classifyResponse(r, true)
      const f = verdictFields(verdict, r.status)
      res = { verdict, status: r.status, discordCode: f.discordCode ?? null, retryAfterMs: f.retryAfterMs ?? null, user: null }
    }
  } catch (err) {
    const verdict = classifyError(err)
    const f = verdictFields(verdict)
    res = { verdict, status: null, discordCode: f.discordCode ?? null, retryAfterMs: f.retryAfterMs ?? null, user: null }
  }
  authEvent({
    severity: res.verdict.kind === 'OK' ? 'info' : 'warn',
    component: 'token-login',
    operation: 'identify',
    corr,
    accountId,
    fp: fp(token),
    ...verdictFields(res.verdict, res.status),
    uaHash: uaHash(USER_AGENT)
  })
  return res
}

// A token Discord's own web client just used is real even when the check above
// could not run (429, network): keep it, with what the token itself says.
function identityWithoutCheck(token: string): Identity {
  return { token, username: null, userId: userIdFromToken(token), avatar: null }
}

// The device cookies Discord sets, under the four names every consumer accepts.
// One shape for every path (login, refresh, hidden clearance window), so the
// stored secret never depends on which flow produced it.
const COOKIE_NAMES = ['cf_clearance', '__dcfduid', '__sdcfduid', '__cfruid']
async function readDiscordCookies(ses: Electron.Session): Promise<{ str: string | null; hasCf: boolean }> {
  try {
    const cookies = await ses.cookies.get({ url: 'https://discord.com' })
    const parts = cookies.filter((c) => COOKIE_NAMES.includes(c.name)).map((c) => `${c.name}=${c.value}`)
    return { str: parts.length ? parts.join('; ') : null, hasCf: parts.some((p) => p.startsWith('cf_clearance=')) }
  } catch {
    return { str: null, hasCf: false }
  }
}

// Read the clearance + device cookies from the (still authenticated) session so
// a captured account can be device-bound without the user pasting it by hand.
// hasCf false = no Cloudflare clearance among them: said to the caller, which
// records it, instead of returning the device cookies as if they were enough.
async function readClearance(ses: Electron.Session): Promise<{ cookie: string | null; hasCf: boolean }> {
  const { str, hasCf } = await readDiscordCookies(ses)
  return { cookie: str, hasCf }
}

// Watch a partition's API requests for the user token its web client sends.
// webRequest keeps ONE listener per session, and fromPartition returns the same
// Session each time: so the listener is wired once per partition and fans out
// to every current watcher. Each watcher gets a disposer; two operations on the
// same partition both see the token, neither replaces the other.
const sniffers = new Map<string, Set<(auth: string) => void>>()
const wired = new Set<string>()

export function sniffAuth(partition: string, onToken: (auth: string) => void): () => void {
  let set = sniffers.get(partition)
  if (!set) {
    set = new Set()
    sniffers.set(partition, set)
  }
  set.add(onToken)
  if (!wired.has(partition)) {
    wired.add(partition)
    session.fromPartition(partition, { cache: true }).webRequest.onBeforeSendHeaders(
      { urls: ['https://discord.com/api/*', 'https://*.discord.com/api/*'] },
      (d, cb) => {
        const h = d.requestHeaders
        const a = (h['Authorization'] ?? h['authorization']) as string | undefined
        if (typeof a === 'string' && a && !/^(Bot |Bearer )/i.test(a) && USER_TOKEN_RE.test(a)) {
          for (const s of sniffers.get(partition) ?? []) s(a)
        }
        cb({ requestHeaders: d.requestHeaders })
      }
    )
  }
  return () => {
    const cur = sniffers.get(partition)
    if (!cur) return
    cur.delete(onToken)
    if (!cur.size) sniffers.delete(partition)
  }
}

// Auto-acquire the Cloudflare clearance cookies for Discord without any user
// action. cf_clearance is bound to the browser + IP + User-Agent, NOT to the
// Discord account, so loading discord.com in a hidden Chromium window (which
// runs Cloudflare's JS challenge like a real browser) yields a cookie that is
// valid for API requests made from the same machine, provided the SAME
// User-Agent is used on those requests. This is what lets a friend who only
// pastes a token still get the browser context that stops secondary accounts
// from being flagged, with zero manual steps.
export async function fetchClearance(
  parent: BrowserWindow | null,
  userAgent: string
): Promise<string | null> {
  const corr = newCorr()
  // The clearance came back without cf_clearance: recorded, not silent.
  const clearanceEvent = (result: string, message: string): void => {
    authEvent({
      severity: 'warn',
      component: 'token-login',
      operation: 'clearance',
      corr,
      uaHash: uaHash(userAgent),
      verdict: 'BLOCKED',
      recoveryAction: 'harvest-clearance',
      recoveryResult: result,
      message: `${message} (mitigated: false)`
    })
  }
  const partition = `temp-cf-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const ses = session.fromPartition(partition, { cache: false })
  const win = new BrowserWindow({
    parent: parent ?? undefined,
    show: false,
    width: 480,
    height: 720,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  })

  const buildCookieString = (): Promise<{ str: string | null; hasCf: boolean }> => readDiscordCookies(ses)
  const wipe = async (): Promise<void> => {
    try {
      await ses.clearStorageData()
    } catch {
      /* best-effort */
    }
    try {
      await ses.clearCache()
    } catch {
      /* best-effort */
    }
  }

  return await new Promise<string | null>((resolve) => {
    let settled = false
    const started = Date.now()
    const finish = (cookie: string | null): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      void wipe().finally(() => {
        if (!win.isDestroyed()) win.destroy()
        resolve(cookie)
      })
    }
    const poll = setInterval(() => {
      void buildCookieString().then(({ str, hasCf }) => {
        const elapsed = Date.now() - started
        // Best case: Cloudflare issued a clearance → take it immediately.
        if (hasCf) finish(str)
        // Otherwise, after a short grace, the device cookies (__dcfduid…) are
        // enough browser context, no challenge means none is needed anyway.
        else if (str && elapsed > 8000) {
          clearanceEvent('device-cookies-only', 'pas de cf_clearance après 8 s, aucun défi Cloudflare')
          finish(str)
        } else if (elapsed > 20000) {
          clearanceEvent(str ? 'device-cookies-only' : 'none', 'délai dépassé')
          finish(str)
        }
      })
    }, 500)
    win.loadURL('https://discord.com/app', { userAgent }).catch(() => finish(null))
  })
}

interface LoginCapture {
  /** Discord account of the captured token, when Discord said it. */
  userId?: string | null
  ok: boolean
  token?: string
  cookie?: string | null
  /** Whether the cookie holds a Cloudflare clearance (false = device cookies only). */
  hasCf?: boolean
  partition?: string
  error?: string
  /** Verdict of the check of the captured token, when one ran. */
  verdict?: Verdict
}

// Wipe a session's storage + cache from disk. Used only when a login is
// cancelled or fails, so a persistent partition is never left half-created.
async function wipeSession(ses: Electron.Session): Promise<void> {
  try {
    await ses.clearStorageData()
  } catch {
    /* best-effort */
  }
  try {
    await ses.clearCache()
  } catch {
    /* best-effort */
  }
}

async function captureViaLogin(parent: BrowserWindow | null): Promise<LoginCapture> {
  // A PERSISTENT per-account partition: the web login (cookies, device ids) is
  // kept on disk after capture, exactly like a browser that never signs out,
  // so the token can be refreshed silently later (refreshViaSession). The
  // partition id is random and carries no account info.
  const partition = `persist:acct-${randomUUID()}`
  const ses = session.fromPartition(partition, { cache: true })
  let captured: string | null = null
  const stopSniff = sniffAuth(partition, (auth) => {
    captured ??= auth
  })

  const win = new BrowserWindow({
    parent: parent ?? undefined,
    modal: !!parent,
    width: 520,
    height: 780,
    autoHideMenuBar: true,
    title: 'Discord',
    backgroundColor: '#0b0a0f',
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  })

  return await new Promise<LoginCapture>((resolve) => {
    let settled = false
    // Success: keep the session on disk so it can refresh the token later.
    const succeed = (res: LoginCapture): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      stopSniff()
      if (!win.isDestroyed()) win.destroy()
      resolve({ ...res, partition })
    }
    // Cancel / failure: no account is saved, so wipe the fresh partition.
    const fail = (error: string): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      stopSniff()
      void wipeSession(ses).finally(() => {
        if (!win.isDestroyed()) win.destroy()
        resolve({ ok: false, error })
      })
    }
    const poll = setInterval(() => {
      const token = captured
      if (token) {
        clearInterval(poll)
        void readClearance(ses).then(({ cookie, hasCf }) => succeed({ ok: true, token, cookie, hasCf }))
      }
    }, 250)
    win.on('closed', () => {
      if (!settled) {
        settled = true
        clearInterval(poll)
        stopSniff()
        void wipeSession(ses)
        resolve({ ok: false, error: 'cancelled' })
      }
    })
    win.loadURL(DISCORD_LOGIN, { userAgent: SESSION_UA }).catch(() => fail('load-failed'))
  })
}

// Refresh a dead token WITHOUT any user action, from the account's persistent
// web session. Opens a hidden window in that partition: because the cookies are
// still on disk, Discord treats it as the same signed-in browser and issues a
// fresh token on its own first authenticated request, which we sniff. No
// password is asked. If the stored session has itself expired (the web login is
// gone), there is nothing to capture and this reports 'session-expired', so the
// caller falls back to a full login. The session is never wiped here.
//
// One refresh per partition at a time: a second caller (the Reconnect button
// while the hub heals the same account) joins the running one instead of
// replacing its sniffer, which used to end in a false 'session-expired'.
// `expectedUserId`, when known, refuses a token minted for another account.
const refreshing = new Map<string, Promise<LoginCapture>>()

export function refreshViaSession(
  partition: string,
  parent: BrowserWindow | null,
  expectedUserId: string | null = null,
  corr: string = newCorr(),
  accountId: string | null = null
): Promise<LoginCapture> {
  if (!partition || !partition.startsWith('persist:')) {
    return Promise.resolve({ ok: false, error: 'no-session' })
  }
  let p = refreshing.get(partition)
  if (!p) {
    const run: Promise<LoginCapture> = runRefresh(partition, parent, expectedUserId, corr, accountId).finally(() => {
      if (refreshing.get(partition) === run) refreshing.delete(partition)
    })
    refreshing.set(partition, run)
    p = run
  }
  return p
}

async function runRefresh(
  partition: string,
  parent: BrowserWindow | null,
  expectedUserId: string | null,
  corr: string,
  accountId: string | null
): Promise<LoginCapture> {
  const ses = session.fromPartition(partition, { cache: true })
  let captured: string | null = null
  const stopSniff = sniffAuth(partition, (auth) => {
    captured ??= auth
  })
  const step = (severity: 'info' | 'warn', recoveryResult: string, extra: Record<string, unknown> = {}): void => {
    authEvent({
      severity,
      component: 'token-login',
      operation: 'refresh',
      corr,
      accountId,
      partitionPresent: true,
      uaHash: uaHash(SESSION_UA),
      recoveryAction: 'session-refresh',
      recoveryResult,
      ...extra
    })
  }

  const win = new BrowserWindow({
    parent: parent ?? undefined,
    show: false,
    width: 520,
    height: 780,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  })

  const sniffed = await new Promise<LoginCapture>((resolve) => {
    let settled = false
    const started = Date.now()
    const finish = (res: LoginCapture): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      stopSniff()
      if (!win.isDestroyed()) win.destroy()
      resolve(res)
    }
    const poll = setInterval(() => {
      const token = captured
      if (token) {
        clearInterval(poll)
        void readClearance(ses).then(({ cookie, hasCf }) => finish({ ok: true, token, cookie, hasCf, partition }))
        return
      }
      // The session loads discord.com/app; if it is still logged in, an
      // authenticated API request fires within a few seconds. If none has by
      // the timeout, the web session is dead and a full re-login is needed.
      if (Date.now() - started > 30000) finish({ ok: false, error: 'session-expired' })
    }, 250)
    win.loadURL('https://discord.com/app', { userAgent: SESSION_UA }).catch(() => finish({ ok: false, error: 'load-failed' }))
  })
  if (!sniffed.ok || !sniffed.token) {
    step('warn', sniffed.error ?? 'refresh-failed')
    return sniffed
  }
  if (!sniffed.hasCf) step('warn', 'no-clearance', { fp: fp(sniffed.token), message: 'cookies sans cf_clearance (mitigated: false)' })

  // Never store a token blindly: it must belong to this account, and Discord
  // must accept it. Any verdict other than OK refuses it, with that verdict as
  // the reason; the stored token is left untouched.
  const mintedFor = userIdFromToken(sniffed.token)
  if (expectedUserId && mintedFor && mintedFor !== expectedUserId) {
    step('warn', 'account-mismatch', { fp: fp(sniffed.token) })
    return { ok: false, error: 'account-mismatch' }
  }
  const check = await identify(sniffed.token, corr, accountId)
  if (check.verdict.kind !== 'OK') {
    step('warn', 'verify-failed', { fp: fp(sniffed.token), ...verdictFields(check.verdict, check.status) })
    return { ok: false, error: check.verdict.kind, verdict: check.verdict }
  }
  if (expectedUserId && check.user?.userId && check.user.userId !== expectedUserId) {
    step('warn', 'account-mismatch', { fp: fp(sniffed.token) })
    return { ok: false, error: 'account-mismatch' }
  }
  step('info', 'ok', { fp: fp(sniffed.token), verdict: 'OK' })
  return { ...sniffed, verdict: check.verdict, userId: check.user?.userId ?? null }
}

// Validate + dedupe local tokens, one probe at a time with a pause between
// them; stops at the first 429 and returns what is already checked.
export async function scanTokens(
  raw: RawLocalToken[],
  probe: (token: string) => Promise<IdentifyResult>,
  delayMs: number
): Promise<TokenScanResult> {
  const seen = new Set<string>()
  const users: CapturedUser[] = []
  let unchecked: Verdict | null = null
  let truncated = false
  for (const { token, origin } of raw) {
    if (seen.has(token)) continue
    if (seen.size) await new Promise((r) => setTimeout(r, delayMs))
    seen.add(token)
    const who = await probe(token)
    if (who.user) users.push({ ...who.user, source: 'local', origin })
    else if (who.verdict.kind !== 'INVALID_CREDENTIAL') unchecked ??= who.verdict
    // Discord asks to slow down: stop here, with what is already checked.
    if (who.verdict.kind === 'RATE_LIMITED') {
      truncated = true
      break
    }
  }
  // Nothing usable because Discord could not be asked: say why, instead of
  // claiming there is no valid token on this PC.
  if (!users.length) return { ok: false, error: unchecked ? verdictText(unchecked) : 'no-valid-token' }
  return truncated ? { ok: true, users, truncated: true } : { ok: true, users }
}

export function setupTokenLogin(getWindow: () => BrowserWindow | null): () => void {
  ipcMain.handle(TOKEN.loginCapture, guarded(async (): Promise<TokenResult> => {
    const corr = newCorr()
    const res = await captureViaLogin(getWindow())
    if (!res.ok || !res.token) return { ok: false, error: res.error ?? 'cancelled' }
    const who = await identify(res.token, corr)
    // Only a refusal discards the capture: a 429, a 5xx, a block or a network
    // cut keep the token Discord's own web client was using a moment ago.
    if (who.verdict.kind === 'INVALID_CREDENTIAL') return { ok: false, error: 'invalid-token' }
    const user = who.user ?? identityWithoutCheck(res.token)
    if (!res.hasCf) {
      authEvent({ severity: 'warn', component: 'token-login', operation: 'login', corr, fp: fp(res.token), recoveryResult: 'no-clearance', message: 'cookies sans cf_clearance (mitigated: false)' })
    }
    return {
      ok: true,
      user: { ...user, source: 'login', cookie: res.cookie ?? null, partition: res.partition ?? null }
    }
  }))

  ipcMain.handle(TOKEN.localAvailable, guarded((): boolean => !!loadLocalImporter()))

  ipcMain.handle(TOKEN.localScan, guarded(async (): Promise<TokenScanResult> => {
    const importer = loadLocalImporter()
    if (!importer) return { ok: false, error: 'unavailable' }
    let raw: RawLocalToken[]
    try {
      raw = await importer.scanLocalTokens()
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
    // Validate + dedupe by resolved account.
    const corr = newCorr()
    return scanTokens(raw, (token) => identify(token, corr), SCAN_DELAY_MS)
  }))

  return () => {
    ipcMain.removeHandler(TOKEN.loginCapture)
    ipcMain.removeHandler(TOKEN.localAvailable)
    ipcMain.removeHandler(TOKEN.localScan)
  }
}
