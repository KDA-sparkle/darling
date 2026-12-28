import { ipcMain, shell, app, type BrowserWindow } from 'electron'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { readSettings, settingsReadable, writeSettings } from '../../store'
import { listEntries } from '../../vault'
import { listBots } from '../../bots/vault'
import {
  ID,
  IDENTITY_BACKEND_URL,
  emptyIdentity,
  type Identity,
  type IdState,
  type AdminStats,
  type AdminUser,
  type PublicStats,
  type LeaderRow,
  type LeaderCategory,
  type Banlist,
  type ProfileReview,
  BAN_KINDS,
  emptyBanlist,
  LEADER_CATEGORIES
} from '../../../shared/identity'

const BASE = IDENTITY_BACKEND_URL
const PING_EVERY = 180_000 // presence heartbeat (every 3 min; the registry coalesces writes)
const LOGIN_TIMEOUT = 150_000 // give up polling after ~2.5 min
const LOGIN_POLL = 2500

let state: IdState = {
  enabled: true,
  installId: null,
  identity: emptyIdentity(),
  pairing: false,
  error: null,
  banned: false,
  banReason: null,
  ownerKnown: false
}

// Identifiant d'appareil anonyme, pour la moderation (bans HWID).
// On lit l'id machine stable fourni par l'OS, puis on n'envoie JAMAIS l'id brut :
// seulement un HASH sale, tronque, impossible a remonter vers la machine. Calcule
// une seule fois par session. Cette collecte est divulguee a l'utilisateur dans
// la page "A propos / Mon profil" (mention visible, cf. renderer).
const HWID_SALT = 'darling-hwid-v1'
let hwidCache: string | null = null

function rawMachineId(): string {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', timeout: 4000, windowsHide: true }
      )
      const m = /MachineGuid\s+REG_SZ\s+([\w-]+)/i.exec(out)
      if (m) return m[1]
    } else if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 4000 })
      const m = /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out)
      if (m) return m[1]
    } else {
      // linux / autres : id machine systemd/dbus
      for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        try {
          const v = readFileSync(p, 'utf8').trim()
          if (v) return v
        } catch {
          /* try next */
        }
      }
    }
  } catch {
    /* fall through to hostname fallback */
  }
  // Repli stable si l'id OS est illisible (jamais vide).
  return `fallback:${hostname()}:${process.platform}:${process.arch}`
}

function machineHwid(): string {
  if (hwidCache) return hwidCache
  hwidCache = createHash('sha256').update(HWID_SALT).update(rawMachineId()).digest('hex').slice(0, 24)
  return hwidCache
}

let getWin: (() => BrowserWindow | null) | null = null
let timer: ReturnType<typeof setInterval> | null = null

function emit(): void {
  getWin?.()?.webContents.send(ID.event, state)
}

/** Narrow the registry's JSON into a safe Identity. */
function toIdentity(j: Record<string, unknown>): Identity {
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    linked: j.linked === true,
    owner: j.owner === true,
    discordId: str(j.discordId),
    username: str(j.username),
    globalName: str(j.globalName),
    avatar: str(j.avatar),
    banner: str(j.banner),
    badges: arr(j.badges),
    roles: arr(j.roles),
    since: typeof j.since === 'number' ? j.since : null,
    totalMs: num(j.totalMs),
    anonName: str(j.anonName),
    sbCount: num(j.sbCount),
    botCount: num(j.botCount),
    bio: str(j.bio),
    bioAt: typeof j.bioAt === 'number' ? j.bioAt : null
  }
}

/** Cumulative Discord quests claimed through the app (the Quest Farm journal). */
function questCount(): number {
  try {
    const p = join(app.getPath('userData'), 'questfarm', 'journal.json')
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    return Array.isArray(raw) ? raw.length : 0
  } catch {
    return 0
  }
}

/** Counts reported to the registry so the leaderboard can rank by them. */
function counts(): { sbCount: number; botCount: number; questCount: number } {
  let sbCount = 0
  let botCount = 0
  try {
    sbCount = listEntries().length
  } catch {
    /* vault not ready */
  }
  try {
    botCount = listBots().length
  } catch {
    /* bots vault not ready */
  }
  return { sbCount, botCount, questCount: questCount() }
}

async function postJson(path: string, body: unknown, headers?: Record<string, string>): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(headers ?? {}) },
      body: JSON.stringify(body)
    })
    // 403 porte le corps { banned:true, reason } : on le lit au lieu de l'ignorer.
    if (!res.ok && res.status !== 400 && res.status !== 403 && res.status !== 404) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

async function getJson(path: string, headers?: Record<string, string>): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${BASE}${path}`, { headers })
    if (!res.ok && res.status !== 401 && res.status !== 403 && res.status !== 404) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/** Null while the settings file cannot be read: the real id may be in it. */
function ensureInstallId(): string | null {
  if (state.installId) return state.installId
  const s = readSettings()
  let id = s.installId
  if (!id) {
    if (!settingsReadable()) return null
    id = randomUUID()
    writeSettings({ installId: id })
  }
  state.installId = id
  return id
}

// The first ping after launch carries fresh:true so the registry marks this
// install online right away despite its hourly presence-flush (which exists to
// stay well under the KV free-tier write cap). Reset only at process start.
let firstPing = true

/** The last admin status the server confirmed, kept for offline starts. */
function setOwnerKnown(on: boolean): void {
  // the file may differ from memory: an imported backup rewrites it
  if (state.ownerKnown === on && readSettings().ownerKnown === on) return
  state.ownerKnown = on
  writeSettings({ ownerKnown: on })
}

/** Follows a server answer about this install; an error body says nothing. */
function noteOwner(j: Record<string, unknown>): void {
  if (j.banned === true) setOwnerKnown(false)
  else if (j.error) return
  else if (typeof j.owner === 'boolean') setOwnerKnown(j.owner)
  else if (j.linked === false) setOwnerKnown(false)
}

// Bumped on logout: an answer asked before it must not bring the status back.
let session = 0

/** Presence heartbeat: registers the install and refreshes the identity. */
async function ping(): Promise<void> {
  if (!state.enabled) return
  const installId = ensureInstallId()
  if (!installId) return
  const c = counts()
  const fresh = firstPing
  firstPing = false
  const asked = session
  const j = await postJson('/ping', {
    installId,
    version: app.getVersion(),
    os: process.platform,
    hwid: machineHwid(),
    fresh,
    sbCount: c.sbCount,
    botCount: c.botCount,
    questCount: c.questCount
  })
  if (!j) {
    // keep last known identity; only note we could not reach the registry
    return
  }
  if (asked !== session) return
  noteOwner(j)
  if (j.banned === true) {
    state.banned = true
    state.banReason = typeof j.reason === 'string' ? j.reason : null
    emit()
    return
  }
  state.banned = false
  state.banReason = null
  state.identity = toIdentity(j)
  state.error = null
  emit()
}

function startLoop(): void {
  stopLoop()
  void ping()
  timer = setInterval(() => void ping(), PING_EVERY)
}

function stopLoop(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

/** Opens Discord OAuth in the browser, then polls until the account is linked. */
async function login(): Promise<{ ok: boolean; error?: string }> {
  const installId = ensureInstallId()
  if (!installId) {
    state.error = 'settings'
    writeSettings({}) // shows the settings alert again
    emit()
    return { ok: false, error: 'settings' }
  }
  state.pairing = true
  state.error = null
  emit()
  try {
    await shell.openExternal(`${BASE}/oauth/start?install=${encodeURIComponent(installId)}`)
  } catch {
    state.pairing = false
    state.error = 'browser'
    emit()
    return { ok: false, error: 'browser' }
  }
  const deadline = Date.now() + LOGIN_TIMEOUT
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, LOGIN_POLL))
    if (!state.pairing) break // cancelled (e.g. logout)
    const j = await getJson(`/me?install=${encodeURIComponent(installId)}`)
    if (j && state.pairing) noteOwner(j)
    if (j && j.banned === true) {
      state.banned = true
      state.banReason = typeof j.reason === 'string' ? j.reason : null
      state.pairing = false
      emit()
      return { ok: false, error: 'banned' }
    }
    if (j && j.linked === true) {
      state.identity = toIdentity(j)
      state.pairing = false
      state.error = null
      emit()
      return { ok: true }
    }
  }
  state.pairing = false
  emit()
  return { ok: false, error: 'timeout' }
}

async function logout(): Promise<void> {
  const installId = ensureInstallId()
  // drop the access at once, even if the registry is unreachable
  const forget = (): void => {
    session++
    setOwnerKnown(false)
    state.identity = emptyIdentity()
    state.pairing = false
    emit()
  }
  forget()
  if (installId) await postJson('/unlink', { installId })
  forget()
}

/** Admin calls authenticate with the install id (allowed only if owner). */
function adminHeaders(): Record<string, string> {
  return { 'x-install-id': ensureInstallId() ?? '' }
}

export function setupIdentity(getWindow: () => BrowserWindow | null): () => void {
  getWin = getWindow
  const s = readSettings()
  state = {
    enabled: s.telemetry,
    installId: s.installId || null,
    identity: emptyIdentity(),
    pairing: false,
    error: null,
    banned: false,
    banReason: null,
    ownerKnown: s.ownerKnown
  }

  ipcMain.handle(ID.getState, () => state)

  ipcMain.handle(ID.setEnabled, (_e, on: boolean) => {
    state.enabled = !!on
    writeSettings({ telemetry: state.enabled })
    if (state.enabled) startLoop()
    else stopLoop()
    emit()
  })

  ipcMain.handle(ID.login, () => login())
  ipcMain.handle(ID.logout, () => logout())
  ipcMain.handle(ID.refresh, () => ping())

  ipcMain.handle(ID.adminStats, async (): Promise<AdminStats | null> => {
    const j = await getJson('/admin/stats', adminHeaders())
    if (!j || j.error) return null
    return {
      installs: Number(j.installs) || 0,
      online: Number(j.online) || 0,
      linkedUsers: Number(j.linkedUsers) || 0,
      versions: (j.versions as Record<string, number>) || {},
      oses: (j.oses as Record<string, number>) || {}
    }
  })

  ipcMain.handle(ID.adminUsers, async (): Promise<AdminUser[]> => {
    const j = await getJson('/admin/users', adminHeaders())
    if (!j || !Array.isArray(j.users)) return []
    return j.users as AdminUser[]
  })

  ipcMain.handle(ID.adminSearch, async (_e, query: string): Promise<AdminUser[]> => {
    const j = await getJson(`/admin/search?q=${encodeURIComponent(query || '')}`, adminHeaders())
    if (!j || !Array.isArray(j.users)) return []
    return j.users as AdminUser[]
  })

  ipcMain.handle(ID.publicStats, async (): Promise<PublicStats | null> => {
    const j = await getJson('/public/stats')
    if (!j || typeof j.online !== 'number') return null
    return { online: Number(j.online) || 0, installs: Number(j.installs) || 0 }
  })

  ipcMain.handle(ID.leaderboard, async (_e, by: LeaderCategory): Promise<LeaderRow[]> => {
    const cat = (LEADER_CATEGORIES as readonly string[]).includes(by) ? by : 'time'
    const j = await getJson(`/public/leaderboard?by=${encodeURIComponent(cat)}`)
    if (!j || !Array.isArray(j.top)) return []
    return j.top as LeaderRow[]
  })

  ipcMain.handle(ID.adminBadge, async (_e, discordId: string, badge: string, action: 'add' | 'remove') => {
    const j = await postJson('/admin/badge', { discordId, badge, action }, adminHeaders())
    if (!j || j.error) return { ok: false }
    return { ok: true, badges: Array.isArray(j.badges) ? (j.badges as string[]) : undefined }
  })

  ipcMain.handle(ID.adminRole, async (_e, discordId: string, role: string, action: 'add' | 'remove') => {
    const j = await postJson('/admin/role', { discordId, role, action }, adminHeaders())
    if (!j || j.error) return { ok: false }
    return { ok: true, roles: Array.isArray(j.roles) ? (j.roles as string[]) : undefined }
  })

  ipcMain.handle(ID.adminBan, async (_e, kind: string, value: string, reason?: string) => {
    const j = await postJson('/admin/ban', { kind, value, reason: reason || null }, adminHeaders())
    if (!j) return { ok: false, error: 'network' }
    if (j.ok !== true) return { ok: false, error: typeof j.error === 'string' ? j.error : 'error' }
    return { ok: true }
  })

  ipcMain.handle(ID.adminUnban, async (_e, kind: string, value: string) => {
    const j = await postJson('/admin/unban', { kind, value }, adminHeaders())
    if (!j) return { ok: false, error: 'network' }
    if (j.ok !== true) return { ok: false, error: typeof j.error === 'string' ? j.error : 'error' }
    return { ok: true }
  })

  ipcMain.handle(ID.setProfile, async (_e, bio: string) => {
    const installId = ensureInstallId()
    if (!installId) return { ok: false, error: 'settings' }
    const j = await postJson('/profile', { installId, bio })
    if (!j) return { ok: false, error: 'network' }
    if (j.banned === true) {
      setOwnerKnown(false)
      state.banned = true
      state.banReason = typeof j.reason === 'string' ? j.reason : null
      emit()
      return { ok: false, error: 'banned' }
    }
    if (j.ok !== true) return { ok: false, error: typeof j.error === 'string' ? j.error : 'error' }
    // Reflect the new bio in the live identity right away.
    state.identity = { ...state.identity, bio: typeof j.bio === 'string' ? j.bio : null, bioAt: typeof j.bioAt === 'number' ? j.bioAt : Date.now() }
    emit()
    return { ok: true, bio: state.identity.bio }
  })

  ipcMain.handle(ID.adminProfiles, async (): Promise<ProfileReview[]> => {
    const j = await getJson('/admin/profiles', adminHeaders())
    if (!j || !Array.isArray(j.profiles)) return []
    return j.profiles as ProfileReview[]
  })

  ipcMain.handle(ID.adminBanlist, async (): Promise<Banlist> => {
    const j = await getJson('/admin/banlist', adminHeaders())
    const bans = j && typeof j.bans === 'object' && j.bans ? (j.bans as Record<string, unknown>) : null
    const out = emptyBanlist()
    if (bans) {
      for (const k of BAN_KINDS) {
        const rec = bans[k]
        if (rec && typeof rec === 'object') out[k] = rec as Banlist[typeof k]
      }
    }
    return out
  })

  // Start the presence heartbeat shortly after launch so startup stays snappy.
  const kickoff = setTimeout(() => {
    if (state.enabled) startLoop()
  }, 4000)

  return () => {
    clearTimeout(kickoff)
    stopLoop()
    getWin = null
    for (const ch of [
      ID.getState,
      ID.setEnabled,
      ID.login,
      ID.logout,
      ID.refresh,
      ID.adminStats,
      ID.adminUsers,
      ID.adminSearch,
      ID.adminBadge,
      ID.adminRole,
      ID.adminBan,
      ID.adminUnban,
      ID.adminBanlist,
      ID.adminProfiles,
      ID.setProfile,
      ID.publicStats,
      ID.leaderboard
    ]) {
      ipcMain.removeHandler(ch)
    }
  }
}
