import { app, BrowserWindow, ipcMain, Notification } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { MODULE_BY_ID, type ModuleId } from '@shared/modules'
import { translate } from '@shared/i18n'
import { APP_ID, NC, type NotifItem, type NotifSettings, type NotifState } from '@shared/notify'
import { showMainWindow } from '../../desktop'
import { readSettings } from '../../store'
import { documentFile, parseObject } from '../../vaultFile'
import { moduleLog } from '../../logging'

/** Lines arriving together leave as one notification. */
const BATCH_MS = 2_000
/** Minimum time between two notifications coming from module logs. */
const GAP_MS = 15_000
/** A repeated line is told again after this wait, which then grows four times. */
const FIRST_WAIT_MS = 60_000
const MAX_WAIT_MS = 60 * 60_000
/** A series ends after a silence of three usual gaps, kept within these bounds. */
const STREAK_MIN_MS = 2 * 60_000
const STREAK_MAX_MS = 15 * 60_000
/** The same line is never told more often than this, however it comes and goes. */
const HOUR_MS = 60 * 60_000
const MAX_PER_HOUR = 6
const FEED_MAX = 500
const KEPT_MAX = 50

interface Queued extends NotifItem {
  key: string
  /** How many times the line came since its streak began. */
  count: number
}

interface Streak {
  item: NotifItem
  count: number
  wait: number
  due: number
  lastSeen: number
  /** The last gaps between two repeats. */
  gaps: number[]
  timer: NodeJS.Timeout | null
}

let getWindow: () => BrowserWindow | null = () => null
let settings: NotifSettings | null = null
let stored = false
const feed: NotifItem[] = []
let pending: Queued[] = []
let timer: NodeJS.Timeout | null = null
let lastSent = 0
const streaks = new Map<string, Streak>()
/** When each line was told during the last hour, across its series. */
const told = new Map<string, number[]>()
// Kept referenced: a collected Notification loses its click, and Windows can
// still be clicked from the notification center long after the toast is gone.
const kept = new Set<Notification>()

const settingsDir = (): string => join(app.getPath('userData'), 'notifications')

function clean(raw: Partial<NotifSettings> | null): NotifSettings {
  return {
    desktop: raw?.desktop === true,
    muted: Array.isArray(raw?.muted) ? raw.muted.filter((m) => typeof m === 'string') : [],
    errorsOnlyDesktop: raw?.errorsOnlyDesktop !== false
  }
}

const settingsPath = (): string => join(settingsDir(), 'settings.json')
let file: ReturnType<typeof documentFile<NotifSettings>> | null = null

// Protected like the modules' stores: a .bak, a damaged file is kept aside and
// told, never silently replaced by the defaults.
const disk = (): NonNullable<typeof file> =>
  (file ??= documentFile<NotifSettings>(settingsPath(), {
    name: 'notifications',
    parse: (text) => {
      const raw = parseObject<Partial<NotifSettings>>(text)
      return raw && clean(raw)
    },
    empty: () => clean(null)
  }))

function config(): NotifSettings {
  if (settings) return settings
  stored = existsSync(settingsPath()) || existsSync(`${settingsPath()}.bak`)
  settings = disk().load()
  return settings
}

function save(patch: Partial<NotifSettings>): NotifSettings {
  settings = clean({ ...config(), ...patch })
  stored = true
  try {
    mkdirSync(settingsDir(), { recursive: true })
  } catch {
    /* the save below reports it */
  }
  disk().save(settings)
  return settings
}

export const isMuted = (module: ModuleId): boolean => config().muted.includes(module)

/** Strips tokens and webhook URLs: a notification stays readable on the lock screen. */
export function redact(text: string): string {
  return text
    .replace(/https?:\/\/\S*\/api(?:\/v\d+)?\/webhooks\/\S+/gi, '[webhook]')
    .replace(/mfa\.[\w-]{20,}/g, '[token]')
    .replace(/[\w-]{23,30}\.[\w-]{6,7}\.[\w-]{25,}/g, '[token]')
    .replace(/(oauth:|Bearer\s+|Bot\s+(?=[\w.-]{30}))[\w.-]+/gi, '[token]')
    .replace(/token\s*…\w+/gi, 'token …')
}

/** What Node says when a request never reached anyone. */
const OFFLINE = /(?:TypeError: )?fetch failed|getaddrinfo (?:ENOTFOUND|EAI_AGAIN) [\w.-]+|connect (?:ENETUNREACH|EHOSTUNREACH|ENETDOWN)(?: [\w.:-]+)?/g

/** A module line made readable and safe to show. */
const readable = (text: string): string => redact(text.replace(OFFLINE, () => translate(readSettings().lang, 'nt.offline')))

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

function present(title: string, body: string, onClick?: () => void, onResult?: (error?: string) => void): void {
  const n = new Notification({ title, body, silent: false })
  n.on('click', () => {
    kept.delete(n)
    showMainWindow()
    onClick?.()
  })
  n.on('show', () => onResult?.())
  n.on('failed', (_e, error) => {
    kept.delete(n)
    moduleLog('notifications').warn(`notification refusée par le système : ${error}`)
    onResult?.(error)
  })
  kept.add(n)
  if (kept.size > KEPT_MAX) kept.delete(kept.values().next().value as Notification)
  n.show()
}

/** A module's own notification (reminder, alert). Only the module mute stops it. */
export function showNotification(module: ModuleId, title: string, body: string, onClick?: () => void): boolean {
  try {
    if (!Notification.isSupported() || isMuted(module)) return false
    present(redact(title), cut(redact(body), 240), onClick)
    return true
  } catch (e) {
    moduleLog('notifications').warn(`notification impossible : ${(e as Error).message}`)
    return false
  }
}

const wanted = (item: NotifItem): boolean => {
  const s = config()
  if (!s.desktop || s.muted.includes(item.module)) return false
  return !s.errorsOnlyDesktop || item.level === 'error' || item.level === 'warn'
}

const rank = (level: string): number => (level === 'error' ? 0 : level === 'warn' ? 1 : 2)

/** The text cut to `max`, keeping the repeat count whole. */
function counted(text: string, count: number, max: number): string {
  const times = count > 1 ? ` (×${count})` : ''
  return cut(text, max - times.length) + times
}

function flush(): void {
  if (timer) clearTimeout(timer)
  timer = null
  const items = pending.filter(wanted).sort((a, b) => rank(a.level) - rank(b.level))
  pending = []
  if (!items.length || !Notification.isSupported()) return
  lastSent = Date.now()
  const lang = readSettings().lang
  const name = (id: ModuleId): string => translate(lang, MODULE_BY_ID[id]?.nameKey ?? id)
  if (items.length === 1) {
    const [only] = items
    const text = only.context ? `${only.context} : ${only.text}` : only.text
    present(`Darling · ${name(only.module)}`, counted(text, only.count, 240))
    return
  }
  const lines = items
    .slice(0, 3)
    .map((i) => counted(`${name(i.module)}${i.context ? ` (${i.context})` : ''} : ${i.text}`, i.count, 100))
  const more = items.length - 3
  if (more > 0) lines.push(translate(lang, more === 1 ? 'nt.moreOne' : 'nt.more', { n: more }))
  present(`Darling · ${translate(lang, 'nt.grouped', { n: items.length })}`, lines.join('\n'))
}

function safeFlush(): void {
  try {
    flush()
  } catch (e) {
    moduleLog('notifications').warn(`notification impossible : ${(e as Error).message}`)
  }
}

function enqueue(key: string, item: NotifItem, count: number): void {
  pending.push({ ...item, key, count })
  if (pending.length > FEED_MAX) pending.shift()
  timer ??= setTimeout(safeFlush, Math.max(BATCH_MS, lastSent + GAP_MS - Date.now()))
}

function over(streak: Streak, now: number): boolean {
  const sorted = [...streak.gaps].sort((a, b) => a - b)
  const usual = sorted[Math.floor(sorted.length / 2)]
  const silence = usual === undefined ? STREAK_MAX_MS : Math.min(Math.max(3 * usual, STREAK_MIN_MS), STREAK_MAX_MS)
  return now - streak.lastSeen > silence
}

function tell(key: string, streak: Streak): void {
  const now = Date.now()
  const recent = (told.get(key) ?? []).filter((at) => now - at < HOUR_MS)
  told.set(key, recent)
  if (recent.length >= MAX_PER_HOUR) {
    streak.timer = setTimeout(() => wake(key, streak), recent[0] + HOUR_MS - now)
    return
  }
  recent.push(now)
  enqueue(key, streak.item, streak.count)
}

/** A repeated line, told now with its count; the next time is further away. */
function tellAgain(key: string, streak: Streak): void {
  if (streak.timer) clearTimeout(streak.timer)
  streak.timer = null
  streak.wait = Math.min(streak.wait * 4, MAX_WAIT_MS)
  streak.due = Date.now() + streak.wait
  tell(key, streak)
}

/** The held repeats are due: a series that has ended is not told as if it went on. */
function wake(key: string, streak: Streak): void {
  if (streak.timer) clearTimeout(streak.timer)
  streak.timer = null
  if (!over(streak, Date.now())) tellAgain(key, streak)
}

/** One event is told at once; its repeats are counted and told less and less often. */
function track(key: string, item: NotifItem): void {
  const now = Date.now()
  let streak = streaks.get(key)
  if (streak && over(streak, now)) {
    if (streak.timer) clearTimeout(streak.timer)
    streak = undefined
  }
  if (!streak) {
    if (streaks.size > FEED_MAX) {
      for (const [k, s] of streaks) if (!s.timer && over(s, now)) streaks.delete(k)
      for (const [k, at] of told) if (!at.some((t) => now - t < HOUR_MS)) told.delete(k)
    }
    const fresh: Streak = { item, count: 1, wait: FIRST_WAIT_MS, due: now + FIRST_WAIT_MS, lastSeen: now, gaps: [], timer: null }
    streaks.set(key, fresh)
    tell(key, fresh)
    return
  }
  streak.gaps = [...streak.gaps.slice(-4), now - streak.lastSeen]
  streak.item = item
  streak.count++
  streak.lastSeen = now
  const queued = pending.find((p) => p.key === key)
  if (queued) queued.count = streak.count
  else if (now >= streak.due) tellAgain(key, streak)
  else {
    const held = streak
    held.timer ??= setTimeout(() => wake(key, held), held.due - now)
  }
}

/** What waits leaves now, at once: the process is about to end. Writes no data. */
export function sendQueued(): void {
  for (const [key, streak] of streaks) if (streak.timer) wake(key, streak)
  safeFlush()
}

/** Every module log line goes through here, whatever page is open. `context` says
 *  where it happened (server, streamer, task); `id` tells apart two lines that
 *  would read the same. */
export function notifyLog(module: ModuleId, level: string, text: string, context: string | null = null, id = context): void {
  try {
    if (level === 'debug') return
    const item: NotifItem = { module, level, text: readable(text), context: context ? redact(context) : null, at: Date.now() }
    feed.push(item)
    if (feed.length > FEED_MAX) feed.splice(0, feed.length - FEED_MAX)
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(NC.item, item)
    if (wanted(item)) track(JSON.stringify([module, level, id, item.text]), item)
  } catch {
    /* a notification must never break the module that logs */
  }
}

/** Reads (never writes) the two Windows switches that silently drop toasts. */
async function windowsBlock(): Promise<NotifState['blocked']> {
  if (process.platform !== 'win32') return null
  const off = (key: string, value: string): Promise<boolean> =>
    new Promise((resolve) =>
      execFile('reg', ['query', key, '/v', value], { windowsHide: true, timeout: 4000 }, (err, out) =>
        resolve(!err && /REG_DWORD\s+0x0\b/.test(String(out)))
      )
    )
  const root = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
  if (await off(`${root}\\PushNotifications`, 'ToastEnabled')) return 'all'
  const id = app.isPackaged ? APP_ID : process.execPath
  return (await off(`${root}\\Notifications\\Settings\\${id}`, 'Enabled')) ? 'app' : null
}

function sendTest(): Promise<{ ok: boolean; error?: string }> {
  if (!Notification.isSupported()) return Promise.resolve({ ok: false, error: 'unsupported' })
  const lang = readSettings().lang
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve({ ok: false, error: 'timeout' }), 5000)
    try {
      present(`Darling · ${translate(lang, 'nt.testTitle')}`, translate(lang, 'nt.testBody'), undefined, (error) => {
        clearTimeout(late)
        resolve(error ? { ok: false, error } : { ok: true })
      })
    } catch (e) {
      clearTimeout(late)
      resolve({ ok: false, error: (e as Error).message })
    }
  })
}

export function setupNotifications(windowGetter: () => BrowserWindow | null): () => void {
  getWindow = windowGetter
  ipcMain.handle(NC.get, async (): Promise<NotifState> => ({
    settings: config(),
    stored,
    feed: [...feed],
    supported: Notification.isSupported(),
    blocked: await windowsBlock()
  }))
  ipcMain.handle(NC.set, (_e, patch: Partial<NotifSettings>) => save(patch))
  ipcMain.handle(NC.test, () => sendTest())
  return () => {
    // the app is closing: what waits leaves now, at once
    sendQueued()
    for (const streak of streaks.values()) if (streak.timer) clearTimeout(streak.timer)
    streaks.clear()
    told.clear()
    for (const channel of [NC.get, NC.set, NC.test]) ipcMain.removeHandler(channel)
  }
}
