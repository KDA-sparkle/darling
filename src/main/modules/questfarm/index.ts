import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  QF2,
  type QfJournalEntry,
  type QfLog,
  type QfOAuthApp,
  type QfQuest,
  type QfState,
  type QfStats
} from '@shared/questfarm'
import { notifyLog } from '../notifications'
import { revealEntry, revealEntrySecret, setEntrySecret } from '../../vault'
import { fetchClearance } from '../../token-login'
import { moduleLog } from '../../logging'
import { verdictText, type Verdict } from '../../auth/classify'
// Vendored, pure-fetch logic from the original "discordquest farm token" project.
// The module exposes { QuestManager, DiscordAPI, USER_AGENT } as ESM named exports.
import { QuestManager as QuestManagerRaw, DiscordAPI as DiscordAPIRaw } from './questManager.js'
import { USER_AGENT as UA_RAW } from '../../discord/clientIdentity'

// The exact desktop User-Agent the quest requests use, the cf_clearance cookie
// must be fetched with this same UA to be accepted by Cloudflare.
const REQUEST_UA = UA_RAW as string

const QuestManager = QuestManagerRaw as unknown as new (
  token: string,
  opts: { dryRun?: boolean; lang?: string; achievementBypass?: boolean; cookie?: string }
) => QuestManagerInstance
const DiscordAPI = DiscordAPIRaw as unknown as new (
  token: string,
  opts?: { cookie?: string }
) => { get(path: string): Promise<unknown>; lastVerdict: Verdict | null }

interface QuestManagerInstance {
  stats: QfStats
  dryRun: boolean
  achievementBypass: boolean
  on(ev: string, cb: (payload: unknown) => void): void
  stop(): void
  loop(intervalMs: number): Promise<void>
  fetchQuests(): Promise<QfQuest[]>
  listOAuth(): Promise<QfOAuthApp[]>
  revokeOAuth(id: string): Promise<boolean>
}

export function setupQuestFarm(getWindow: () => BrowserWindow | null): () => void {
  let token: string | null = null
  let user: string | null = null
  // Per-account cf_clearance cookie (loaded from the vault entry, shared with
  // Badges). Sent on every request so secondary accounts aren't flagged.
  let sessCookie = ''
  // The connected saved account (when connected from the vault), so the cookie
  // can be bound to the right entry.
  let connectedVaultId: string | null = null
  let active: QuestManagerInstance | null = null
  let dryRun = false
  let achievementBypass = false
  let lastQuests: QfQuest[] = []
  let logs: QfLog[] = []
  const stats = (): QfStats => active?.stats ?? { found: 0, completed: 0, claimed: 0, credits: 0 }

  // ---- persistent claimed-quests journal (survives restarts) ----
  const dir = join(app.getPath('userData'), 'questfarm')
  const journalPath = join(dir, 'journal.json')
  const loadJournal = (): QfJournalEntry[] => {
    try {
      const raw = JSON.parse(readFileSync(journalPath, 'utf8'))
      return Array.isArray(raw) ? (raw as QfJournalEntry[]) : []
    } catch {
      return []
    }
  }
  const saveJournal = (entries: QfJournalEntry[]): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(journalPath, JSON.stringify(entries, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }
  const recordClaim = (entry: QfJournalEntry): QfJournalEntry[] => {
    const entries = loadJournal()
    // de-dupe by quest id: keep the latest claim for a given quest
    const next = [entry, ...entries.filter((e) => e.id !== entry.id)].slice(0, 500)
    saveJournal(next)
    return next
  }

  const emit = (payload: unknown): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(QF2.event, payload)
  }

  const flog = moduleLog('questfarm')
  const pushLog = (level: string, msg: string): void => {
    const l: QfLog = { level, msg, at: Date.now() }
    logs.push(l)
    if (logs.length > 400) logs = logs.slice(-300)
    flog.write(level, msg)
    notifyLog('questfarm', level, msg)
    emit({ kind: 'log', log: l })
  }

  // Auto-acquire the account's browser context (cf_clearance) with no manual
  // step, the key fix for a friend who only pastes a token. Guarded against
  // concurrent runs so firing it on connect can never open two windows or loop.
  let cookieBusy = false
  const autoFetchCookie = async (): Promise<boolean> => {
    if (cookieBusy) return false
    cookieBusy = true
    try {
      pushLog('info', 'récupération du cookie cf_clearance…')
      const cookie = await fetchClearance(getWindow(), REQUEST_UA)
      if (!cookie) {
        pushLog('warn', 'cookie non récupéré (réessaie, ou colle-le à la main)')
        return false
      }
      sessCookie = cookie
      if (connectedVaultId) setEntrySecret(connectedVaultId, 'cookie', cookie)
      pushLog('ok', cookie.includes('cf_clearance=') ? 'cookie cf_clearance récupéré ✓' : 'contexte navigateur récupéré ✓')
      // Refresh quests now that we have the browser context, so the first scan
      // after connect benefits from the cookie even though the fetch ran async.
      if (token && !active) {
        try {
          const tmp = new QuestManager(token, { lang: 'fr', cookie: sessCookie })
          tmp.on('log', (l) => forwardLog(l as QfLog & { net?: boolean }))
          lastQuests = await tmp.fetchQuests()
          emit({ kind: 'quests', quests: lastQuests })
        } catch {
          /* best-effort rescan */
        }
      }
      emit({ kind: 'state', running: !!active })
      return true
    } finally {
      cookieBusy = false
    }
  }

  const state = (): QfState => ({
    hasToken: !!token,
    user,
    running: !!active,
    dryRun,
    achievementBypass,
    hasCookie: !!sessCookie.trim(),
    canBindCookie: !!connectedVaultId,
    stats: stats(),
    quests: lastQuests,
    logs: logs.slice(-300)
  })

  const resolveToken = (opts: { vaultId?: string; token?: string }): string | null => {
    if (opts.vaultId) return revealEntry(opts.vaultId)
    const t = (opts.token ?? '').trim()
    return t || null
  }

  // Every quest-manager log line: always written to the detailed file log, but
  // low-level per-request/debug lines are kept out of the small UI console.
  const forwardLog = (l: QfLog & { net?: boolean }): void => {
    flog.write(l.level, l.msg)
    if (l.level === 'debug' || l.net) return
    notifyLog('questfarm', l.level, l.msg)
    logs.push(l)
    if (logs.length > 400) logs = logs.slice(-300)
    emit({ kind: 'log', log: l })
  }

  const attach = (m: QuestManagerInstance): void => {
    m.on('log', (l) => forwardLog(l as QfLog & { net?: boolean }))
    m.on('quests', (q) => {
      lastQuests = q as QfQuest[]
      emit({ kind: 'quests', quests: q })
    })
    m.on('stats', (s) => emit({ kind: 'stats', stats: s }))
    m.on('claim', (entry) => {
      recordClaim(entry as QfJournalEntry)
      emit({ kind: 'claim', entry })
    })
    m.on('progress', () => {
      /* progress is reflected on the next quests emit */
    })
    m.on('stopped', () => {
      // a replaced instance (forget then start) must not clear the current one
      if (active !== m) return
      active = null
      emit({ kind: 'state', running: false })
    })
  }

  ipcMain.handle(QF2.getState, () => state())

  ipcMain.handle(QF2.useToken, async (_e, opts: { vaultId?: string; token?: string }) => {
    const t = resolveToken(opts)
    if (!t) return { ok: false, error: 'No token provided' }
    // Bind this session to the account's own cookie (saved vault accounts only).
    connectedVaultId = opts.vaultId ?? null
    sessCookie = opts.vaultId ? revealEntrySecret(opts.vaultId, 'cookie') ?? '' : ''
    // Masked diagnostic so you can SEE whether the token value actually changes
    // between connects or is merely rejected, never logs the secret itself.
    pushLog(
      'info',
      `connexion token (len ${t.length})${opts.vaultId ? ' [compte sauvegardé]' : ' [collé]'}`
    )
    try {
      const api = new DiscordAPI(t, { cookie: sessCookie })
      const me = (await api.get('/users/@me')) as
        | {
            username?: string
            __status__?: number
            nsfw_allowed?: boolean | null
            age_verification_status?: number
          }
        | null
      if (!me || me.__status__) {
        // only a refusal of the token is one: a block, a 429 or a cut are said as such
        const verdict = api.lastVerdict ?? { kind: 'UNKNOWN' as const, status: me?.__status__ ?? 0 }
        const dead = verdict.kind === 'INVALID_CREDENTIAL'
        pushLog(
          'warn',
          dead
            ? `token refusé par Discord (HTTP ${me?.__status__ ?? '?'}), invalidé côté Discord, l'app ne le modifie pas`
            : `connexion impossible : ${verdictText(verdict)}`
        )
        return { ok: false, error: dead ? 'Invalid token' : verdictText(verdict) }
      }
      token = t
      user = me.username ?? null
      pushLog('ok', `connecté : ${user ?? '?'} (token accepté)`)
      // Age indicator: Discord blocks the quests API for minor accounts. A 401
      // on /quests/@me while /users/@me works is almost always an adult/age gate.
      const adult = me.nsfw_allowed === true
      pushLog(
        adult ? 'info' : 'warn',
        adult
          ? 'compte adulte (nsfw_allowed=true), accès aux quêtes autorisé'
          : `compte NON adulte (nsfw_allowed=${me.nsfw_allowed === null ? 'null' : me.nsfw_allowed}), Discord bloque souvent les quêtes pour les comptes mineurs (401 attendu)`
      )
      // We deliberately do NOT auto-fetch the cookie on connect. It only ever
      // returned "device" cookies (useless for the quests API), opened an extra
      // discord.com window on every connect, and historically caused a
      // logout/token-change loop. Cookies are strictly opt-in now: the manual
      // "fetch cookie" button, or a cf_clearance pasted into the vault.
      return { ok: true, user: user ?? undefined }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle(QF2.forget, () => {
    active?.stop()
    active = null
    token = null
    user = null
    sessCookie = ''
    connectedVaultId = null
    lastQuests = []
    return state()
  })

  ipcMain.handle(QF2.scan, async () => {
    if (!token) return []
    const tmp = new QuestManager(token, { lang: 'fr', cookie: sessCookie })
    tmp.on('log', (l) => forwardLog(l as QfLog & { net?: boolean }))
    lastQuests = await tmp.fetchQuests()
    return lastQuests
  })

  ipcMain.handle(QF2.start, (_e, opts: { dryRun?: boolean; achievementBypass?: boolean; intervalMs?: number }) => {
    if (!token) return { ok: false, error: 'No token' }
    if (active) return { ok: true }
    dryRun = !!opts?.dryRun
    achievementBypass = !!opts?.achievementBypass
    const m = new QuestManager(token, { dryRun, achievementBypass, lang: 'fr', cookie: sessCookie })
    attach(m)
    active = m
    emit({ kind: 'state', running: true })
    m.loop(opts?.intervalMs || 900_000).catch(() => {
        if (active !== m) return
      active = null
      emit({ kind: 'state', running: false })
    })
    return { ok: true }
  })

  ipcMain.handle(QF2.stop, () => {
    active?.stop()
  })

  // ---- OAuth2 authorization management ----
  ipcMain.handle(QF2.oauthList, async () => {
    if (!token) return []
    const tmp = new QuestManager(token, { lang: 'fr', cookie: sessCookie })
    return tmp.listOAuth()
  })

  ipcMain.handle(QF2.oauthRevoke, async (_e, id: string) => {
    if (!token || !id) return []
    const tmp = new QuestManager(token, { lang: 'fr', cookie: sessCookie })
    await tmp.revokeOAuth(id)
    return tmp.listOAuth()
  })

  // ---- per-account cf_clearance cookie (anti-flag) ----
  ipcMain.handle(QF2.setCookie, (_e, cookie: string) => {
    sessCookie = (cookie ?? '').trim()
    // Persist onto the connected account's vault entry (shared with Badges).
    if (connectedVaultId) setEntrySecret(connectedVaultId, 'cookie', sessCookie)
    return state()
  })

  ipcMain.handle(QF2.autoCookie, async () => {
    if (!token) return state()
    await autoFetchCookie()
    return state()
  })

  // ---- persistent journal ----
  ipcMain.handle(QF2.journal, () => loadJournal())
  ipcMain.handle(QF2.clearJournal, () => {
    saveJournal([])
    return [] as QfJournalEntry[]
  })

  return () => {
    active?.stop()
    ipcMain.removeHandler(QF2.getState)
    ipcMain.removeHandler(QF2.useToken)
    ipcMain.removeHandler(QF2.forget)
    ipcMain.removeHandler(QF2.scan)
    ipcMain.removeHandler(QF2.start)
    ipcMain.removeHandler(QF2.stop)
    ipcMain.removeHandler(QF2.oauthList)
    ipcMain.removeHandler(QF2.oauthRevoke)
    ipcMain.removeHandler(QF2.setCookie)
    ipcMain.removeHandler(QF2.autoCookie)
    ipcMain.removeHandler(QF2.journal)
    ipcMain.removeHandler(QF2.clearJournal)
  }
}