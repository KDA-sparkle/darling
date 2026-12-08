import { app, BrowserWindow, dialog, ipcMain, session, type Session } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CK, CK_CHARSET, type CkHit, type CkState, type CkStartOpts, type CkStatus } from '@shared/checker'

const REGISTER_URL = 'https://discord.com/api/v9/auth/register'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0'
// A static fingerprint is enough to get a validation answer from the endpoint.
const FINGERPRINT = '1077366796466600087.SNw19DJbgQ8dJS4MBYJYHx5ocJ4'

// Discord usernames: 2–32 chars, a–z 0–9 _ . — but not starting/ending with a
// dot and no consecutive dots. We sample from a safe alphabet and keep the dot
// out of the edges to avoid wasting probes on obviously-invalid names.
function randomUsername(length: number): string {
  const n = Math.max(2, Math.min(32, Math.floor(length) || 4))
  let out = ''
  for (let i = 0; i < n; i++) {
    out += CK_CHARSET[Math.floor(Math.random() * CK_CHARSET.length)]
  }
  return out
}

function parseList(text: string): string[] {
  return Array.from(
    new Set(
      (text || '')
        .split(/[\s,]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 2 && s.length <= 32)
    )
  )
}

export function setupChecker(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'checker')

  // Dedicated, in-memory session so proxy rules never touch the main app.
  let sess: Session | null = null
  const getSession = (): Session => {
    if (!sess) sess = session.fromPartition('checker-probe')
    return sess
  }

  let proxies: string[] = []
  let proxyIdx = 0
  let useProxy = false

  let running = false
  let cancel = false
  const tested = new Set<string>()
  const available: string[] = []
  let takenCount = 0
  let errorCount = 0
  let recent: CkHit[] = []
  let lastUsername: string | null = null

  const state = (): CkState => ({
    running,
    checked: tested.size,
    availableCount: available.length,
    takenCount,
    errorCount,
    available: available.slice(-500),
    recent: recent.slice(-200),
    proxyCount: proxies.length,
    useProxy,
    lastUsername
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(CK.event, state())
  }

  const applyProxy = async (): Promise<void> => {
    const s = getSession()
    if (useProxy && proxies.length) {
      const p = proxies[proxyIdx % proxies.length]
      proxyIdx++
      try {
        await s.setProxy({ proxyRules: `https=${p};http=${p}` })
      } catch {
        /* keep going on local IP */
      }
    } else {
      try {
        await s.setProxy({ mode: 'direct' })
      } catch {
        /* noop */
      }
    }
  }

  const probe = async (username: string): Promise<CkStatus> => {
    await applyProxy()
    const payload = {
      fingerprint: FINGERPRINT,
      email: `${username}@gmail.com`,
      username,
      password: 'Test1234@!',
      invite: null,
      consent: true,
      date_of_birth: '2000-01-01',
      gift_code_sku_id: null,
      captcha_key: null
    }
    try {
      const res = await getSession().fetch(REGISTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': UA,
          Origin: 'https://discord.com',
          Referer: 'https://discord.com/register',
          'X-Fingerprint': FINGERPRINT
        },
        body: JSON.stringify(payload)
      })
      if (res.status === 200) return 'dispo'
      if (res.status === 429) return 'erreur' // rate-limited
      let json: { errors?: { username?: { _errors?: { message: string }[] } } } = {}
      try {
        json = (await res.json()) as typeof json
      } catch {
        return res.status === 201 ? 'dispo' : 'erreur'
      }
      const uErr = json.errors?.username?._errors?.[0]?.message?.toLowerCase()
      if (uErr) {
        if (uErr.includes('already') || uErr.includes('taken') || uErr.includes('déjà'))
          return 'pris'
        if (uErr.includes('invalid') || uErr.includes('valid')) return 'invalide'
        return 'pris'
      }
      // No username error but not 200 → usually the name passed validation and
      // the request only failed on captcha/other fields → available.
      return 'dispo'
    } catch {
      return 'erreur'
    }
  }

  const record = (username: string, status: CkStatus): void => {
    tested.add(username)
    lastUsername = username
    recent.push({ username, status, at: Date.now() })
    if (recent.length > 300) recent = recent.slice(-200)
    if (status === 'dispo') available.push(username)
    else if (status === 'pris') takenCount++
    else errorCount++
  }

  const run = async (opts: CkStartOpts): Promise<void> => {
    if (running) return
    running = true
    cancel = false
    useProxy = !!opts.useProxy
    const delay = Math.max(0, Math.floor(opts.delayMs ?? 500))
    emit()

    const pending: string[] =
      opts.mode === 'list'
        ? parseList(opts.usernames ?? '')
        : Array.from({ length: Math.max(1, Math.min(100000, Math.floor(opts.count ?? 50))) }, () =>
            randomUsername(opts.length ?? 4)
          )

    try {
      for (const username of pending) {
        if (cancel) break
        if (tested.has(username)) continue
        const status = await probe(username)
        record(username, status)
        emit()
        if (delay) await new Promise((r) => setTimeout(r, delay + Math.random() * 120))
      }
    } finally {
      running = false
      try {
        await getSession().setProxy({ mode: 'direct' })
      } catch {
        /* noop */
      }
      emit()
    }
  }

  // --------------------------------------------------------------- handlers
  ipcMain.handle(CK.getState, () => state())

  ipcMain.handle(CK.start, (_e, opts: CkStartOpts) => {
    void run(opts)
    return state()
  })

  ipcMain.handle(CK.stop, () => {
    cancel = true
    return state()
  })

  ipcMain.handle(CK.clear, () => {
    tested.clear()
    available.length = 0
    takenCount = 0
    errorCount = 0
    recent = []
    lastUsername = null
    emit()
    return state()
  })

  ipcMain.handle(CK.setProxies, (_e, text: string) => {
    proxies = (text || '')
      .split(/[\s,]+/)
      .map((p) => p.trim())
      .filter((p) => /^[\w.-]+:\d+$/.test(p))
    proxyIdx = 0
    emit()
    return state()
  })

  ipcMain.handle(CK.exportAvailable, async () => {
    if (!available.length) return { ok: false }
    const win = getWindow()
    const def = join(dir, `disponibles_${Date.now()}.txt`)
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      /* noop */
    }
    const res = win
      ? await dialog.showSaveDialog(win, {
          title: 'Exporter les pseudos disponibles',
          defaultPath: def,
          filters: [{ name: 'Texte', extensions: ['txt'] }]
        })
      : { canceled: false, filePath: def }
    if (res.canceled || !res.filePath) return { ok: false }
    try {
      writeFileSync(res.filePath, available.join('\n'), 'utf8')
      return { ok: true, path: res.filePath, count: available.length }
    } catch {
      return { ok: false }
    }
  })

  return () => {
    cancel = true
    ipcMain.removeHandler(CK.getState)
    ipcMain.removeHandler(CK.start)
    ipcMain.removeHandler(CK.stop)
    ipcMain.removeHandler(CK.clear)
    ipcMain.removeHandler(CK.setProxies)
    ipcMain.removeHandler(CK.exportAvailable)
  }
}
