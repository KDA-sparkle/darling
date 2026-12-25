import { app, BrowserWindow, ipcMain, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TOKEN, type CapturedUser, type TokenResult, type TokenScanResult } from '@shared/token'

const DISCORD_LOGIN = 'https://discord.com/login'
// A recent desktop-Chrome UA so Discord serves the normal login (it blocks
// unknown/embedded browsers otherwise).
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

// Discord user tokens: either an `mfa.<...>` blob, or three dot-separated
// base64url segments. Deliberately loose but enough to reject Bot/Bearer junk.
const USER_TOKEN_RE = /^(mfa\.[\w-]{20,}|[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{25,})$/

interface RawLocalToken {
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

// Resolve the account behind a token (also the implicit validity check).
async function identify(token: string): Promise<Omit<CapturedUser, 'source' | 'origin'> | null> {
  try {
    const r = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: token }
    })
    if (!r.ok) return null
    const u = (await r.json()) as { id?: string; username?: string; avatar?: string | null }
    return {
      token,
      username: u.username ?? null,
      userId: u.id ?? null,
      avatar: u.avatar ?? null
    }
  } catch {
    return null
  }
}

// Read the cf_clearance cookie from the (still authenticated) temp session so a
// captured account can be device-bound without the user pasting it by hand.
async function readClearance(ses: Electron.Session): Promise<string | null> {
  try {
    const cookies = await ses.cookies.get({ name: 'cf_clearance' })
    const c = cookies.find((x) => (x.domain ?? '').includes('discord'))
    return c?.value ? `cf_clearance=${c.value}` : null
  } catch {
    return null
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

  const COOKIE_NAMES = ['cf_clearance', '__dcfduid', '__sdcfduid', '__cfruid']
  const buildCookieString = async (): Promise<{ str: string | null; hasCf: boolean }> => {
    try {
      const cookies = await ses.cookies.get({ url: 'https://discord.com' })
      const parts = cookies
        .filter((c) => COOKIE_NAMES.includes(c.name))
        .map((c) => `${c.name}=${c.value}`)
      return {
        str: parts.length ? parts.join('; ') : null,
        hasCf: parts.some((p) => p.startsWith('cf_clearance='))
      }
    } catch {
      return { str: null, hasCf: false }
    }
  }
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
        else if (str && elapsed > 8000) finish(str)
        else if (elapsed > 20000) finish(str)
      })
    }, 500)
    win.loadURL('https://discord.com/app', { userAgent }).catch(() => finish(null))
  })
}

interface LoginCapture {
  ok: boolean
  token?: string
  cookie?: string | null
  partition?: string
  error?: string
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

  ses.webRequest.onBeforeSendHeaders(
    { urls: ['https://discord.com/api/*', 'https://*.discord.com/api/*'] },
    (details, cb) => {
      if (!captured) {
        const h = details.requestHeaders
        const auth = (h['Authorization'] ?? h['authorization']) as string | undefined
        if (typeof auth === 'string' && auth && !/^(Bot |Bearer )/i.test(auth) && USER_TOKEN_RE.test(auth)) {
          captured = auth
        }
      }
      cb({ requestHeaders: details.requestHeaders })
    }
  )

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
      if (!win.isDestroyed()) win.destroy()
      resolve({ ...res, partition })
    }
    // Cancel / failure: no account is saved, so wipe the fresh partition.
    const fail = (error: string): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      void wipeSession(ses).finally(() => {
        if (!win.isDestroyed()) win.destroy()
        resolve({ ok: false, error })
      })
    }
    const poll = setInterval(() => {
      if (captured) {
        clearInterval(poll)
        void readClearance(ses).then((cookie) => succeed({ ok: true, token: captured!, cookie }))
      }
    }, 250)
    win.on('closed', () => {
      if (!settled) {
        settled = true
        clearInterval(poll)
        void wipeSession(ses)
        resolve({ ok: false, error: 'cancelled' })
      }
    })
    win.loadURL(DISCORD_LOGIN, { userAgent: CHROME_UA }).catch(() => fail('load-failed'))
  })
}

// Refresh a dead token WITHOUT any user action, from the account's persistent
// web session. Opens a hidden window in that partition: because the cookies are
// still on disk, Discord treats it as the same signed-in browser and issues a
// fresh token on its own first authenticated request, which we sniff. No
// password is asked. If the stored session has itself expired (the web login is
// gone), there is nothing to capture and this reports 'session-expired', so the
// caller falls back to a full login. The session is never wiped here.
export async function refreshViaSession(
  partition: string,
  parent: BrowserWindow | null
): Promise<LoginCapture> {
  if (!partition || !partition.startsWith('persist:')) {
    return { ok: false, error: 'no-session' }
  }
  const ses = session.fromPartition(partition, { cache: true })
  let captured: string | null = null

  ses.webRequest.onBeforeSendHeaders(
    { urls: ['https://discord.com/api/*', 'https://*.discord.com/api/*'] },
    (details, cb) => {
      if (!captured) {
        const h = details.requestHeaders
        const auth = (h['Authorization'] ?? h['authorization']) as string | undefined
        if (typeof auth === 'string' && auth && !/^(Bot |Bearer )/i.test(auth) && USER_TOKEN_RE.test(auth)) {
          captured = auth
        }
      }
      cb({ requestHeaders: details.requestHeaders })
    }
  )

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

  return await new Promise<LoginCapture>((resolve) => {
    let settled = false
    const started = Date.now()
    const finish = (res: LoginCapture): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      if (!win.isDestroyed()) win.destroy()
      resolve(res)
    }
    const poll = setInterval(() => {
      if (captured) {
        clearInterval(poll)
        void readClearance(ses).then((cookie) => finish({ ok: true, token: captured!, cookie, partition }))
        return
      }
      // The session loads discord.com/app; if it is still logged in, an
      // authenticated API request fires within a few seconds. If none has by
      // the timeout, the web session is dead and a full re-login is needed.
      if (Date.now() - started > 30000) finish({ ok: false, error: 'session-expired' })
    }, 250)
    win.loadURL('https://discord.com/app', { userAgent: CHROME_UA }).catch(() => finish({ ok: false, error: 'load-failed' }))
  })
}

export function setupTokenLogin(getWindow: () => BrowserWindow | null): () => void {
  ipcMain.handle(TOKEN.loginCapture, async (): Promise<TokenResult> => {
    const res = await captureViaLogin(getWindow())
    if (!res.ok || !res.token) return { ok: false, error: res.error ?? 'cancelled' }
    const who = await identify(res.token)
    if (!who) return { ok: false, error: 'invalid-token' }
    return {
      ok: true,
      user: { ...who, source: 'login', cookie: res.cookie ?? null, partition: res.partition ?? null }
    }
  })

  ipcMain.handle(TOKEN.localAvailable, (): boolean => !!loadLocalImporter())

  ipcMain.handle(TOKEN.localScan, async (): Promise<TokenScanResult> => {
    const importer = loadLocalImporter()
    if (!importer) return { ok: false, error: 'unavailable' }
    let raw: RawLocalToken[]
    try {
      raw = await importer.scanLocalTokens()
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
    // Validate + dedupe by resolved account.
    const seen = new Set<string>()
    const users: CapturedUser[] = []
    for (const { token, origin } of raw) {
      if (seen.has(token)) continue
      seen.add(token)
      const who = await identify(token)
      if (who) users.push({ ...who, source: 'local', origin })
    }
    if (!users.length) return { ok: false, error: 'no-valid-token' }
    return { ok: true, users }
  })

  return () => {
    ipcMain.removeHandler(TOKEN.loginCapture)
    ipcMain.removeHandler(TOKEN.localAvailable)
    ipcMain.removeHandler(TOKEN.localScan)
  }
}
