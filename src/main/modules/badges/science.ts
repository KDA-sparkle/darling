// Ported from spoof-discord-badges: builds the exact client-shaped events the
// real Discord desktop app posts to /api/v9/science, plus the super-properties
// and analytics-token handshake they require.
import { randomUUID } from 'node:crypto'
import type { BgGame } from './catalog'

const API = 'https://discord.com/api/v9'
export const ME_URL = `${API}/users/@me?with_analytics_token=true`
export const ME_PLAIN = `${API}/users/@me`
export const BADGES_URL = `${API}/users/@me/badges`
export const STATS_URL = `${API}/users/@me/activities/statistics/applications`
const SCIENCE_URL = `${API}/science`
const PROPERTIES_URL = 'https://cordapi.dolfi.es/api/v2/properties/windows'

const CLIENT_VERSION = '1.0.9253'
const CLIENT_BUILD_NUMBER = 594031
const NATIVE_BUILD_NUMBER = 88414
const OS_VERSION = '10.0.26200'
export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) discord/1.0.9253 Chrome/148.0.7778.280 ' +
  'Electron/42.7.1 Safari/537.36'

const RETRY_429_WAIT = 5000

// key -> [label, unit, [[threshold, tierName], ...]]
export const ACTIVITY: Record<string, [string, string, Array<[number, string]>]> = {
  game_time: [
    'temps de jeu', 'h',
    [[1, 'Casual'], [5, 'Curious'], [20, 'Keen'], [75, 'Dedicated'], [150, 'Committed'],
      [300, 'Serious'], [500, 'Devoted'], [1000, 'Ironclad'], [2000, 'Unshakable'], [5000, 'Eternal']]
  ],
  variety: [
    'variété', 'jeux',
    [[2, 'Dabbler'], [5, 'Explorer'], [10, 'Collector'], [20, 'Enthusiast'], [35, 'Connoisseur'],
      [50, 'Devotee'], [65, 'Archivist'], [80, 'Curator'], [90, 'Virtuoso'], [100, 'Universalist']]
  ],
  streaming: [
    'stream', 'h',
    [[1, 'Newcomer'], [5, 'Fledgling'], [20, 'Breakout'], [75, 'Standout'], [150, 'Trendsetter'],
      [300, 'Headliner'], [500, 'Superstar'], [1000, 'Sensation'], [2000, 'Visionary'], [5000, 'Phenomenon']]
  ]
}

export const NITRO: Record<number, string> = { 1: 'Nitro Classic', 2: 'Nitro', 3: 'Nitro Basic' }

// public_flags bit -> [label, glyph]
export const FLAGS: Record<number, [string, string]> = {
  1: ['Discord Staff', '⚙'], 2: ['Partenaire', '✦'], 4: ['HypeSquad Events', '♬'],
  8: ['Bug Hunter', '✦'], 64: ['Bravery', '◆'], 128: ['Brilliance', '◇'], 256: ['Balance', '○'],
  512: ['Early Supporter', '✿'], 16384: ['Bug Hunter Or', '✧'], 65536: ['Bot vérifié', '✓'],
  131072: ['Développeur vérifié', '⌘'], 262144: ['Modérateur certifié', '✚'], 4194304: ['Active Developer', '▶']
}

export function userIdFromToken(token: string): string {
  try {
    const first = token.split('.', 1)[0]
    return Buffer.from(first, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

export function snowflakeDate(userId: string): string {
  try {
    const ms = Number(BigInt(userId) >> 22n) + 1420070400000
    const d = new Date(ms)
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
  } catch {
    return '?'
  }
}

function localProps(): Record<string, unknown> {
  return {
    os: 'Windows', browser: 'Discord Client', release_channel: 'stable',
    client_version: CLIENT_VERSION, os_version: OS_VERSION, os_arch: 'x64', app_arch: 'x64',
    system_locale: 'en-GB', has_client_mods: false, browser_user_agent: USER_AGENT,
    browser_version: '42.7.1', os_sdk_version: '26200', client_build_number: CLIENT_BUILD_NUMBER,
    native_build_number: NATIVE_BUILD_NUMBER, client_event_source: null, client_app_state: 'focused'
  }
}

export async function fetchProps(): Promise<Record<string, unknown>> {
  try {
    const r = await fetch(PROPERTIES_URL, {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT }
    })
    const j = (await r.json()) as { properties?: Record<string, unknown> }
    return j.properties ?? localProps()
  } catch {
    return localProps()
  }
}

export function buildSuperProps(
  props: Record<string, unknown>,
  launchSignature: string,
  heartbeatSession: string
): string {
  const full = {
    ...props,
    client_launch_id: randomUUID(),
    launch_signature: launchSignature,
    client_heartbeat_session_id: heartbeatSession
  }
  return Buffer.from(JSON.stringify(full)).toString('base64')
}

export async function readAnalyticsToken(token: string, superProps: string): Promise<string> {
  const r = await fetch(ME_URL, {
    headers: { authorization: token, 'user-agent': USER_AGENT, 'x-super-properties': superProps }
  })
  if (!r.ok) throw new Error(`token rejected (${r.status})`)
  const data = (await r.json()) as { analytics_token?: string }
  if (!data.analytics_token) throw new Error('no analytics_token in response')
  return data.analytics_token
}

/** Live auth/session context mutated by the module and read at post time. */
export interface ScienceCtx {
  token: string
  cookie: string
  fingerprint: string
  analyticsToken: string
  superProps: string
  heartbeatSession: string
  launchSignature: string
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class ScienceClient {
  private seq = 0
  constructor(private ctx: ScienceCtx) {}

  private next(): number {
    return ++this.seq
  }

  buildLaunch(game: BgGame, ts: number): Record<string, unknown> {
    const props: Record<string, unknown> = {
      client_track_timestamp: ts,
      client_heartbeat_session_id: this.ctx.heartbeatSession,
      event_sequence_number: this.next(),
      game: game.name, game_id: game.id,
      verified: true, elevated: false, is_launcher: false,
      game_platform: 'desktop', detection_method: 'verified_game',
      is_overlay_enabled: false, is_overlay_game_enabled: true,
      is_overlay_game_source: 'OOP_DEFAULT_DATABASE',
      fullscreen_type: 'UNKNOWN', hardware_display_count: 1, overlay_method: 'Disabled',
      activity_status_enabled: true, activity_status_shared_guilds: [],
      current_user_status: 'online', game_detection_enabled: true,
      executable_path: game.exe,
      voice_channel_id: null, voice_channel_type: null,
      voice_channel_bitrate: null, voice_channel_guild_id: null,
      hidden_by_distributor: false, game_metadata: null,
      client_performance_cpu: null, client_performance_memory: null,
      cpu_core_count: null, accessibility_features: 0, rendered_locale: 'en-GB',
      launch_signature: this.ctx.launchSignature,
      client_rtc_state: null, client_app_state: 'focused', client_send_timestamp: ts
    }
    if (this.ctx.fingerprint) props['executable_fingerprint'] = this.ctx.fingerprint
    return { type: 'launch_game', properties: props }
  }

  buildHeartbeat(
    game: BgGame, durationMs: number, sessionId: string, initial: boolean, final: boolean, ts: number
  ): Record<string, unknown> {
    return {
      type: 'running_game_heartbeat',
      properties: {
        client_track_timestamp: ts,
        client_heartbeat_session_id: this.ctx.heartbeatSession,
        event_sequence_number: this.next(),
        game_id: game.id, game_name: game.name, game_metadata: null,
        game_executable: game.exe, game_detection_enabled: true,
        initial_heartbeat: initial, final_heartbeat: final,
        game_session_id: sessionId, duration_tracked_ms: durationMs,
        rtc_connection_id: null, media_session_id: null,
        launch_signature: this.ctx.launchSignature,
        client_app_state: 'focused', client_send_timestamp: ts
      }
    }
  }

  buildSession(game: BgGame, durationMs: number, endTs: number): Record<string, unknown>[] {
    const sid = randomUUID()
    const start = Math.max(0, endTs - durationMs)
    return [
      this.buildHeartbeat(game, 0, sid, true, false, start),
      this.buildLaunch(game, start + 200),
      this.buildHeartbeat(game, durationMs, sid, false, true, endTs)
    ]
  }

  private streamBase(ts: number, guildId: string, channelId: string, channelType = 2): Record<string, unknown> {
    return {
      client_track_timestamp: ts,
      client_send_timestamp: ts,
      client_heartbeat_session_id: this.ctx.heartbeatSession,
      launch_signature: this.ctx.launchSignature,
      event_sequence_number: this.next(),
      client_app_state: 'focused',
      guild_id: guildId, channel_id: channelId, channel_type: channelType
    }
  }

  buildStreamJoin(ts: number, g: string, c: string): Record<string, unknown> {
    return { type: 'media_session_joined', properties: this.streamBase(ts, g, c) }
  }
  buildStreamStart(ts: number, g: string, c: string): Record<string, unknown> {
    return { type: 'video_stream_started', properties: this.streamBase(ts, g, c) }
  }
  buildStreamHeartbeat(durationMs: number, totalMs: number, ts: number, g: string, c: string): Record<string, unknown> {
    const p = this.streamBase(ts, g, c)
    p['duration_tracked_ms'] = durationMs
    p['total_duration_ms'] = totalMs
    return { type: 'video_stream_heartbeat', properties: p }
  }
  buildStreamEnd(durationMs: number, ts: number, g: string, c: string): Record<string, unknown> {
    const p = this.streamBase(ts, g, c)
    p['duration_ms'] = durationMs
    return { type: 'video_stream_ended', properties: p }
  }

  async post(events: Record<string, unknown>[]): Promise<number> {
    const body = JSON.stringify({ token: this.ctx.analyticsToken, events })
    const headers: Record<string, string> = {
      accept: '*/*', 'accept-language': 'en-GB',
      authorization: this.ctx.token, 'content-type': 'application/json',
      cookie: this.ctx.cookie, origin: 'https://discord.com',
      referer: 'https://discord.com/channels/@me',
      'user-agent': USER_AGENT, 'x-debug-options': 'bugReporterEnabled',
      'x-discord-locale': 'en-GB', 'x-discord-timezone': 'Europe/Oslo',
      'x-super-properties': this.ctx.superProps
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(SCIENCE_URL, { method: 'POST', body, headers })
        if (r.status === 429 && attempt < 2) {
          await sleep(RETRY_429_WAIT * (attempt + 1))
          continue
        }
        return r.status
      } catch {
        if (attempt < 2) {
          await sleep(1000)
          continue
        }
        return 0
      }
    }
    return 0
  }
}

// ── session distribution helpers (ported) ─────────────────────────────────

function lognormal(mu: number, sigma: number): number {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  return Math.exp(mu + sigma * n)
}

export function distributeHours(totalHours: number, n: number): number[] {
  if (n <= 0) return []
  const raw = Array.from({ length: n }, () => lognormal(1.0, 0.9))
  const s = raw.reduce((a, b) => a + b, 0)
  return raw.map((h) => (h / s) * totalHours)
}

export function splitSessions(hours: number, maxSessionH = 12): number[] {
  if (hours <= 0) return []
  const out: number[] = []
  let remaining = hours
  while (remaining > 0) {
    const s = Math.min(remaining, maxSessionH * 0.4 + Math.random() * (maxSessionH * 0.6))
    out.push(s)
    remaining -= s
  }
  return out
}

export function scheduleSessions(sessionsH: number[]): Array<[number, number]> {
  const now = Date.now()
  const day = 86_400_000
  let cursor = now - Math.floor(Math.random() * 14 * day)
  const slots: Array<[number, number]> = []
  for (const h of sessionsH) {
    const dur = Math.max(60_000, Math.floor(h * 3_600_000))
    const start = cursor - dur
    slots.push([start, cursor])
    cursor = start - Math.floor((2 + Math.random() * 22) * 3_600_000)
  }
  return slots
}
