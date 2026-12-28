import { ipcMain, shell, app, type BrowserWindow } from 'electron'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { readSettings, replaceSettings, settingsReadable, writeSettings } from '../../store'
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
const ANSWER_TIMEOUT = 15_000 // a silent server must not keep a sign-in or a sign-out waiting

let state: IdState = {
  enabled: true,
  installId: null,
  identity: emptyIdentity(),
  pairing: false,
  error: null,
  offline: false,
  banned: false,
  banReason: null,
  logoutPending: false,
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

// The last linked profile, to show it offline. It sits at the root of userData,
// which backups never read or write, and has no backup copy to come back from.
const profilePath = (): string => join(app.getPath('userData'), 'profile.json')

/** Sets the profile the server gave (or took away) and keeps the disk in step. */
function keepProfile(identity: Identity): void {
  state.identity = identity
  try {
    if (!identity.linked) rmSync(profilePath(), { force: true })
    // never the admin flag: a remembered profile grants nothing
    else writeFileSync(profilePath(), JSON.stringify({ installId: state.installId, identity: { ...identity, owner: false } }))
  } catch {
    /* only a convenience */
  }
}

function lastProfile(installId: string): Identity {
  try {
    const saved = JSON.parse(readFileSync(profilePath(), 'utf8'))
    if (saved.installId === installId) return { ...toIdentity(saved.identity), owner: false }
  } catch {
    /* none kept */
  }
  return emptyIdentity()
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

async function postJson(path: string, body: unknown, headers?: Record<string, string>, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(headers ?? {}) },
      body: JSON.stringify(body),
      signal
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
    const res = await fetch(`${BASE}${path}`, { headers, signal: AbortSignal.timeout(ANSWER_TIMEOUT) })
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
    writeSettings({ installId: id, installIdNew: true })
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

function noteLinked(j: Record<string, unknown>): void {
  if (j.linked === true && readSettings().installIdNew) writeSettings({ installIdNew: false })
}

/** Remembers a ban across restarts. Only the ping checks every install, so only it can lift one. */
function noteBan(j: Record<string, unknown>, fromPing = false): void {
  const banned = j.banned === true
  if (banned) keepProfile(emptyIdentity())
  if (!banned && (!fromPing || j.error)) return
  if (readSettings().installBanned !== banned) writeSettings({ installBanned: banned })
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

/** Presence heartbeat: registers the install and refreshes the identity. True once answered. */
async function ping(): Promise<boolean> {
  // nothing is registered for an install that is signing out: only the sign-out is retried
  if (state.logoutPending) {
    await finishLogout()
    return false
  }
  if (!state.enabled) return false
  const installId = ensureInstallId()
  if (!installId) return false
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
  }, undefined, AbortSignal.timeout(ANSWER_TIMEOUT))
  if (!j) {
    // keep last known identity; only note we could not reach the registry
    if (asked === session) {
      state.offline = true
      emit()
    }
    return false
  }
  if (asked !== session) return false
  state.offline = false
  noteOwner(j)
  noteBan(j, true)
  noteLinked(j)
  if (j.banned === true) {
    state.banned = true
    state.banReason = typeof j.reason === 'string' ? j.reason : null
    emit()
    return true
  }
  state.banned = false
  state.banReason = null
  keepProfile(toIdentity(j))
  state.error = null
  emit()
  return true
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

type Renewal = 'linked' | 'banned' | 'offline' | 'pending' | null

/** Releases the current id and takes a new one. Null once done, else why it was not. */
async function renewInstallId(): Promise<Renewal> {
  const installId = ensureInstallId()
  if (!installId) return 'pending'
  state.pairing = true
  state.error = null
  emit()
  const stop = (reason: Renewal): Renewal => {
    state.pairing = false
    if (reason === 'offline') state.error = 'unreachable'
    emit()
    return reason
  }
  const refuseBanned = (reason: unknown): Renewal => {
    setOwnerKnown(false)
    state.banned = true
    state.banReason = typeof reason === 'string' ? reason : state.banReason
    return stop('banned')
  }
  const me = await getJson(`/me?install=${encodeURIComponent(installId)}`)
  // a banned install keeps its id
  if (me?.banned === true) {
    noteBan(me)
    return refuseBanned(me.reason)
  }
  // without a clear answer nothing changes, unless a sign-out is already waiting
  if (!state.logoutPending) {
    if (!me || me.error) return stop('offline')
    // already signed in: take the identity back, nothing to renew
    if (me.linked === true) {
      noteOwner(me)
      noteLinked(me)
      state.offline = false
      keepProfile(toIdentity(me))
      return stop('linked')
    }
    // for an unlinked install, only the ping tells whether it is banned
    if (state.enabled && !(await ping())) return stop('offline')
    if (state.banned || readSettings().installBanned) return refuseBanned(null)
  }
  session++
  setOwnerKnown(false)
  keepProfile(emptyIdentity())
  state.logoutPending = true
  writeSettings({ logoutPending: true })
  if (!(await finishLogout())) return stop('pending')
  return readSettings().installBanned ? stop('banned') : null
}

/** Opens Discord OAuth in the browser, then polls until the account is linked. */
async function login(): Promise<{ ok: boolean; error?: string }> {
  // a sign-in always starts from an id that no earlier sign-in or version has used
  if (state.logoutPending || (ensureInstallId() && !readSettings().installIdNew)) {
    const stopped = await renewInstallId()
    if (stopped === 'linked') return { ok: true }
    if (stopped) return { ok: false, error: stopped }
  }
  const installId = ensureInstallId()
  if (!installId) {
    state.error = 'settings'
    writeSettings({}) // shows the settings alert again
    emit()
    return { ok: false, error: 'settings' }
  }
  state.pairing = true
  const asked = session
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
    if (asked !== session) break
    if (j && state.pairing) noteOwner(j)
    if (j) noteBan(j)
    if (j) noteLinked(j)
    if (j && j.banned === true) {
      state.banned = true
      state.banReason = typeof j.reason === 'string' ? j.reason : null
      state.pairing = false
      emit()
      return { ok: false, error: 'banned' }
    }
    if (j && j.linked === true) {
      state.offline = false
      keepProfile(toIdentity(j))
      state.pairing = false
      state.error = null
      emit()
      return { ok: true }
    }
  }
  // a sign-out took over: `pairing` may already belong to a newer sign-in
  if (asked === session) state.pairing = false
  emit()
  return { ok: false, error: 'timeout' }
}

/** Only a clear yes from the server counts. */
async function unlink(installId: string): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/unlink`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ installId }),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT)
    })
    const j = (await res.json()) as Record<string, unknown> | null
    if (j?.banned === true) noteBan(j)
    return res.ok && j?.ok === true && j.banned !== true
  } catch {
    return false
  }
}

async function release(): Promise<boolean> {
  const old = state.installId
  state.error = null
  if (!old || !(await unlink(old))) return false
  // a banned install keeps its id
  if (state.banned || readSettings().installBanned) writeSettings({ logoutPending: false })
  else {
    const next = randomUUID()
    if (!replaceSettings({ installId: next, installIdNew: true, logoutPending: false }, old)) {
      writeSettings({ installId: old, logoutPending: true })
      // the server said yes: the file is what holds the sign-out back
      state.error = 'settings'
      emit()
      return false
    }
    state.installId = next
  }
  state.logoutPending = false
  session++
  emit()
  return true
}

let signingIn: ReturnType<typeof login> | null = null

/** One sign-in at a time: a second request gets the one already running. */
function startLogin(): ReturnType<typeof login> {
  if (signingIn) return signingIn
  const run = login().finally(() => {
    if (signingIn === run) signingIn = null
  })
  signingIn = run
  return run
}

let unlinking: Promise<boolean> | null = null

/** Has the server release this install, then gives it a new id. False while not done. */
function finishLogout(): Promise<boolean> {
  unlinking ??= release().finally(() => {
    unlinking = null
  })
  return unlinking
}

async function logout(): Promise<void> {
  const installId = ensureInstallId()
  // drop the access at once, even if the registry is unreachable
  const forget = (): void => {
    session++
    // the sign-in this cancels must not be handed to the next request
    signingIn = null
    setOwnerKnown(false)
    keepProfile(emptyIdentity())
    state.pairing = false
    emit()
  }
  forget()
  if (!installId) return
  // kept on disk until confirmed, so a restart retries it
  state.logoutPending = true
  writeSettings({ logoutPending: true })
  emit()
  await finishLogout()
  forget()
}

/** Admin calls authenticate with the install id (allowed only if owner). */
function adminHeaders(): Record<string, string> {
  return { 'x-install-id': state.logoutPending ? '' : (ensureInstallId() ?? '') }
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
    offline: false,
    banned: false,
    banReason: null,
    ownerKnown: s.ownerKnown,
    logoutPending: s.logoutPending
  }
  unlinking = null
  signingIn = null
  if (s.logoutPending || s.installBanned) keepProfile(emptyIdentity())
  else if (s.installId) state.identity = lastProfile(s.installId)

  ipcMain.handle(ID.getState, () => state)

  ipcMain.handle(ID.setEnabled, (_e, on: boolean) => {
    state.enabled = !!on
    if (!state.enabled) state.offline = false
    writeSettings({ telemetry: state.enabled })
    if (state.enabled) startLoop()
    else stopLoop()
    emit()
  })

  ipcMain.handle(ID.login, () => startLogin())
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
    if (state.logoutPending) return { ok: false, error: 'pending' }
    const installId = ensureInstallId()
    if (!installId) return { ok: false, error: 'settings' }
    const asked = session
    const j = await postJson('/profile', { installId, bio })
    if (!j) return { ok: false, error: 'network' }
    if (asked !== session) return { ok: false, error: 'error' }
    if (j.banned === true) {
      noteBan(j)
      setOwnerKnown(false)
      state.banned = true
      state.banReason = typeof j.reason === 'string' ? j.reason : null
      emit()
      return { ok: false, error: 'banned' }
    }
    if (j.ok !== true) return { ok: false, error: typeof j.error === 'string' ? j.error : 'error' }
    // Reflect the new bio in the live identity right away.
    keepProfile({ ...state.identity, bio: typeof j.bio === 'string' ? j.bio : null, bioAt: typeof j.bioAt === 'number' ? j.bioAt : Date.now() })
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
    else if (state.logoutPending) void finishLogout()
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
