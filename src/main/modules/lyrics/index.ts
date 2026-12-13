import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  LY,
  LY_DEFAULT_CONFIG,
  LY_KEY_LINE,
  LY_KEY_SONG,
  type LyConfig,
  type LyLine,
  type LyLog,
  type LyPlayback,
  type LyState,
  type LyTrack
} from '@shared/lyrics'
import { moduleLog } from '../../logging'
import { dynValues } from '../../dynvalues/engine'

const flog = moduleLog('lyrics')
const SOURCE = 'lyrics'
const MAX_LOGS = 50
const MAX_RESULTS = 15
const TICK_MS = 250
const FETCH_TIMEOUT_MS = 12000
// LRCLIB asks clients to identify themselves; the app and its public repo only.
const USER_AGENT = 'Darling (https://github.com/KDA-sparkle/darling)'
const API = 'https://lrclib.net/api'

interface LrcRecord {
  id: number
  trackName?: string
  artistName?: string
  albumName?: string
  duration?: number
  instrumental?: boolean
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

function toTrack(r: LrcRecord): LyTrack {
  return {
    id: Number(r.id),
    name: String(r.trackName || '?'),
    artist: String(r.artistName || '?'),
    album: String(r.albumName || ''),
    duration: Number(r.duration) || 0,
    synced: !!(r.syncedLyrics && r.syncedLyrics.trim()),
    plain: !!(r.plainLyrics && r.plainLyrics.trim()),
    instrumental: r.instrumental === true
  }
}

/** "[01:23.45] text" lines → sorted { t, text }. A line may carry several stamps. */
function parseLrc(lrc: string): LyLine[] {
  const out: LyLine[] = []
  const stamp = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps: number[] = []
    stamp.lastIndex = 0
    let m: RegExpExecArray | null
    let end = 0
    while ((m = stamp.exec(raw))) {
      const sec = Number(m[2].replace(':', '.'))
      stamps.push(Math.round((Number(m[1]) * 60 + sec) * 1000))
      end = stamp.lastIndex
    }
    if (!stamps.length) continue
    const text = raw.slice(end).trim()
    for (const t of stamps) out.push({ t, text })
  }
  return out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0))
}

function parsePlain(txt: string): LyLine[] {
  return txt
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((text) => ({ t: null, text }))
}

async function getJson(url: string): Promise<unknown> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctl.signal })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function cleanConfig(c: Partial<LyConfig>): LyConfig {
  return {
    loop: c.loop !== false,
    offsetMs: Math.max(-30000, Math.min(30000, Math.round(Number(c.offsetMs) || 0))),
    plainIntervalSec: Math.max(3, Math.min(120, Math.round(Number(c.plainIntervalSec) || LY_DEFAULT_CONFIG.plainIntervalSec)))
  }
}

const IDLE: LyPlayback = { track: null, running: false, positionMs: 0, lengthMs: 0, lines: [], lineIndex: -1 }

export function setupLyrics(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'lyrics')
  const file = join(dir, 'config.json')

  let config: LyConfig = { ...LY_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) config = cleanConfig(JSON.parse(readFileSync(file, 'utf8')))
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const saveConfig = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify(config, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  let searching = false
  let results: LyTrack[] = []
  let error: string | null = null
  let logs: LyLog[] = []
  // Full search records (lyrics included), so starting a track needs no 2nd call.
  const cache = new Map<number, LrcRecord>()

  let playback: LyPlayback = { ...IDLE }
  let startedAt = 0
  let timer: ReturnType<typeof setInterval> | null = null
  let lastPushAt = 0

  const addLog = (level: string, text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    if (level === 'error') flog.error(text)
    else if (level === 'warn') flog.warn(text)
    else flog.info(text)
  }

  const state = (): LyState => ({ config, searching, results, error, playback, logs })
  const push = (): void => {
    lastPushAt = Date.now()
    getWindow()?.webContents.send(LY.event, state())
  }

  /** Index of the line playing at `pos` (synced) or of the current plain line. */
  const lineAt = (pos: number): number => {
    const lines = playback.lines
    if (!lines.length) return -1
    if (lines[0].t === null) return Math.min(lines.length - 1, Math.floor(pos / (config.plainIntervalSec * 1000)))
    let idx = -1
    for (let i = 0; i < lines.length; i++) {
      if ((lines[i].t as number) + config.offsetMs <= pos) idx = i
      else break
    }
    return idx
  }

  /** Last non-empty line at or before the current one (blank lines keep the previous). */
  const currentText = (): string => {
    if (!playback.running) return ''
    for (let i = playback.lineIndex; i >= 0; i--) {
      const t = playback.lines[i]?.text
      if (t) return t
    }
    return ''
  }

  const lengthFor = (lines: LyLine[], track: LyTrack): number => {
    if (lines.length && lines[0].t === null) return lines.length * config.plainIntervalSec * 1000
    const last = lines.length ? (lines[lines.length - 1].t as number) + config.offsetMs + 5000 : 0
    return Math.max(track.duration * 1000, last)
  }

  const stopTimer = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }

  const tick = (): void => {
    if (!playback.running) return
    let pos = Date.now() - startedAt
    if (pos >= playback.lengthMs) {
      if (config.loop) {
        startedAt = Date.now()
        pos = 0
      } else {
        stop('fin du morceau')
        return
      }
    }
    const idx = lineAt(pos)
    const changed = idx !== playback.lineIndex
    playback = { ...playback, positionMs: pos, lineIndex: idx }
    // Push on every new line, and about once a second for the progress bar.
    if (changed || Date.now() - lastPushAt >= 1000) push()
  }

  const stop = (why?: string): void => {
    stopTimer()
    if (playback.running) addLog('info', `paroles arrêtées${why ? ` (${why})` : ''}`)
    playback = { ...playback, running: false, positionMs: 0, lineIndex: -1 }
    push()
  }

  const begin = (): void => {
    startedAt = Date.now()
    playback = { ...playback, running: true, positionMs: 0, lineIndex: lineAt(0) }
    stopTimer()
    timer = setInterval(tick, TICK_MS)
    push()
  }

  dynValues.register(LY_KEY_LINE, SOURCE, currentText)
  dynValues.register(LY_KEY_SONG, SOURCE, () =>
    playback.running && playback.track ? `${playback.track.artist} - ${playback.track.name}` : ''
  )

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(LY.getState, (): LyState => state())

  ipcMain.handle(LY.search, async (_e, query: string): Promise<LyState> => {
    const q = String(query ?? '').trim().slice(0, 200)
    if (!q) {
      results = []
      error = 'mod.lyrics.errEmpty'
      push()
      return state()
    }
    searching = true
    error = null
    push()
    try {
      const data = await getJson(`${API}/search?q=${encodeURIComponent(q)}`)
      const list = Array.isArray(data) ? (data as LrcRecord[]) : []
      cache.clear()
      for (const r of list) if (r && typeof r.id === 'number') cache.set(r.id, r)
      // Songs with lyrics first, synced ones before plain ones.
      results = list
        .filter((r) => r && typeof r.id === 'number')
        .map(toTrack)
        .sort((a, b) => Number(b.synced) - Number(a.synced) || Number(b.plain) - Number(a.plain))
        .slice(0, MAX_RESULTS)
      if (!results.length) error = 'mod.lyrics.errNoResult'
      addLog('info', `recherche « ${q} » : ${results.length} résultat(s)`)
    } catch (err) {
      results = []
      error = 'mod.lyrics.errNetwork'
      addLog('error', `recherche échouée : ${(err as Error).message}`)
    }
    searching = false
    push()
    return state()
  })

  ipcMain.handle(LY.start, async (_e, trackId: number): Promise<LyState> => {
    const id = Number(trackId)
    error = null
    let rec = cache.get(id) || null
    if (!rec || (!rec.syncedLyrics && !rec.plainLyrics)) {
      try {
        rec = (await getJson(`${API}/get/${id}`)) as LrcRecord | null
      } catch (err) {
        error = 'mod.lyrics.errNetwork'
        addLog('error', `chargement des paroles : ${(err as Error).message}`)
        push()
        return state()
      }
    }
    if (!rec) {
      error = 'mod.lyrics.errNotFound'
      push()
      return state()
    }
    const track = toTrack(rec)
    const lines = rec.syncedLyrics && rec.syncedLyrics.trim() ? parseLrc(rec.syncedLyrics) : rec.plainLyrics ? parsePlain(rec.plainLyrics) : []
    if (!lines.some((l) => l.text)) {
      error = track.instrumental ? 'mod.lyrics.errInstrumental' : 'mod.lyrics.errNoLyrics'
      push()
      return state()
    }
    stopTimer()
    playback = { track, running: false, positionMs: 0, lengthMs: lengthFor(lines, track), lines, lineIndex: -1 }
    addLog('love', `paroles lancées : ${track.artist} - ${track.name}${lines[0].t === null ? ' (non synchronisées)' : ''}`)
    begin()
    return state()
  })

  ipcMain.handle(LY.stop, (): LyState => {
    stop()
    return state()
  })

  ipcMain.handle(LY.restart, (): LyState => {
    if (playback.track && playback.lines.length) begin()
    return state()
  })

  ipcMain.handle(LY.setConfig, (_e, patch: Partial<LyConfig>): LyState => {
    config = cleanConfig({ ...config, ...(patch || {}) })
    saveConfig()
    if (playback.track) playback = { ...playback, lengthMs: lengthFor(playback.lines, playback.track) }
    push()
    return state()
  })

  ipcMain.handle(LY.clearLog, (): LyState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Paroles prêt')

  return () => {
    stopTimer()
    dynValues.unregister(LY_KEY_LINE, SOURCE)
    dynValues.unregister(LY_KEY_SONG, SOURCE)
    for (const ch of Object.values(LY)) {
      if (ch !== LY.event) ipcMain.removeHandler(ch)
    }
  }
}
