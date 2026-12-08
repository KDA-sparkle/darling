import { app, BrowserWindow, ipcMain, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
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

async function captureViaLogin(
  parent: BrowserWindow | null
): Promise<{ ok: boolean; token?: string; cookie?: string | null; error?: string }> {
  // No `persist:` prefix → an in-memory session that is discarded afterwards.
  const partition = `temp-login-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const ses = session.fromPartition(partition, { cache: false })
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

  return await new Promise((resolve) => {
    let settled = false
    const finish = (res: { ok: boolean; token?: string; cookie?: string | null; error?: string }): void => {
      if (settled) return
      settled = true
      clearInterval(poll)
      void wipe().finally(() => {
        if (!win.isDestroyed()) win.destroy()
        resolve(res)
      })
    }
    const poll = setInterval(() => {
      if (captured) {
        clearInterval(poll)
        // grab the Cloudflare clearance cookie before the session is wiped
        void readClearance(ses).then((cookie) => finish({ ok: true, token: captured!, cookie }))
      }
    }, 250)
    win.on('closed', () => {
      if (!settled) {
        settled = true
        clearInterval(poll)
        void wipe()
        resolve({ ok: false, error: 'cancelled' })
      }
    })
    win.loadURL(DISCORD_LOGIN, { userAgent: CHROME_UA }).catch(() => finish({ ok: false, error: 'load-failed' }))
  })
}

export function setupTokenLogin(getWindow: () => BrowserWindow | null): () => void {
  ipcMain.handle(TOKEN.loginCapture, async (): Promise<TokenResult> => {
    const res = await captureViaLogin(getWindow())
    if (!res.ok || !res.token) return { ok: false, error: res.error ?? 'cancelled' }
    const who = await identify(res.token)
    if (!who) return { ok: false, error: 'invalid-token' }
    return { ok: true, user: { ...who, source: 'login', cookie: res.cookie ?? null } }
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
