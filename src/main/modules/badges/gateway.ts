// Minimal read-only Discord gateway client: connects, identifies with the same
// client-shaped super-properties the REST side uses, and reports *our own*
// presence (status + custom status + current activity). Ported from
// spoof-discord-badges' gateway, but over plain JSON frames (encoding=json, no
// zlib-stream) using the `ws` client, so there is no inflate bookkeeping.
import WebSocket from 'ws'
import type { BgPresence, BgStatus } from '@shared/badges'
import { USER_AGENT, userIdFromToken } from './science'

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=9&encoding=json'

// Mirror of the identify block from the origin project (desktop client shape).
const CLIENT_VERSION = '1.0.9253'
const CLIENT_BUILD_NUMBER = 594031
const NATIVE_BUILD_NUMBER = 88414
const OS_VERSION = '10.0.26200'

type Json = Record<string, unknown>

/** Pull status + custom status + activity out of a presence/session object. */
function readPresence(pres: Json): Omit<BgPresence, 'link'> {
  const status = (typeof pres['status'] === 'string' ? pres['status'] : 'online') as BgStatus
  let customStatus: string | null = null
  let customEmoji: BgPresence['customEmoji'] = null
  let activity: string | null = null
  const acts = Array.isArray(pres['activities']) ? (pres['activities'] as Json[]) : []
  for (const act of acts) {
    const kind = typeof act['type'] === 'number' ? (act['type'] as number) : -1
    if (kind === 4) {
      // custom status
      customStatus = typeof act['state'] === 'string' ? (act['state'] as string) : null
      const emoji = act['emoji']
      if (emoji && typeof emoji === 'object') {
        const e = emoji as Json
        customEmoji = {
          id: typeof e['id'] === 'string' ? (e['id'] as string) : null,
          name: typeof e['name'] === 'string' ? (e['name'] as string) : null,
          animated: e['animated'] === true
        }
        if (!customStatus && customEmoji.name) customStatus = customEmoji.name
      }
    } else if (kind === 0 || kind === 1 || kind === 2 || kind === 3 || kind === 5) {
      // playing / streaming / listening / watching / competing
      if (typeof act['name'] === 'string') activity = act['name'] as string
    }
  }
  return { status, customStatus, customEmoji, activity }
}

/** A gateway activity we broadcast (Playing a game: type 0 + application_id). */
export interface GatewayActivity {
  name: string
  type: number
  application_id?: string
  timestamps?: { start?: number; end?: number }
}

export interface PresenceGateway {
  stop(): void
  /**
   * Broadcast our own presence activities over op 3 (and keep them across
   * reconnects). Used by Live Idle to show a real-time "Playing <game>".
   */
  setActivities(activities: GatewayActivity[]): void
}

/**
 * Connect, keep the socket alive, and call `onPresence` whenever our own
 * presence is (re)established. Reconnects with backoff; stops cleanly on stop().
 */
export function startPresenceGateway(
  token: string,
  superProps: string,
  onPresence: (p: BgPresence) => void
): PresenceGateway {
  const uid = userIdFromToken(token)
  let stopped = false
  let ws: WebSocket | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let seq: number | null = null
  let acked = true
  let attempt = 0
  // Activities we broadcast as our own presence (Live Idle "Playing <game>").
  let currentActivities: GatewayActivity[] = []

  const emit = (p: Omit<BgPresence, 'link'>): void => onPresence({ ...p, link: 'live' })

  const clearTimers = (): void => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  const sendJson = (payload: Json): void => {
    try {
      ws?.send(JSON.stringify(payload))
    } catch {
      /* socket may be closing */
    }
  }

  const identify = (): void => {
    // The gateway derives most client metadata from these properties; they match
    // the REST super-properties so the two look like one client.
    let props: Json = {}
    try {
      props = JSON.parse(Buffer.from(superProps, 'base64').toString('utf8')) as Json
    } catch {
      props = {}
    }
    sendJson({
      op: 2,
      d: {
        token,
        capabilities: 161,
        properties: {
          os: 'Windows',
          browser: 'Discord Client',
          device: '',
          system_locale: 'en-GB',
          browser_user_agent: USER_AGENT,
          browser_version: '42.7.1',
          os_version: OS_VERSION,
          os_arch: 'x64',
          app_arch: 'x64',
          release_channel: 'stable',
          client_build_number: (props['client_build_number'] as number) ?? CLIENT_BUILD_NUMBER,
          native_build_number: (props['native_build_number'] as number) ?? NATIVE_BUILD_NUMBER,
          client_version: CLIENT_VERSION,
          client_event_source: null
        },
        compress: false,
        client_state: { guild_versions: {} },
        // GUILDS | GUILD_PRESENCES, lets READY/own presence come through.
        intents: 257,
        presence: {
          status: 'online',
          since: 0,
          activities: currentActivities,
          afk: false
        }
      }
    })
  }

  // Broadcast the current activities as our live presence (op 3).
  const broadcastPresence = (): void => {
    sendJson({
      op: 3,
      d: { status: 'online', since: 0, activities: currentActivities, afk: false }
    })
  }

  const startHeartbeat = (intervalMs: number): void => {
    clearTimers()
    acked = true
    // first beat jittered, then every interval
    const first = setTimeout(() => {
      beat()
      heartbeatTimer = setInterval(beat, intervalMs)
    }, Math.floor(intervalMs * Math.random()))
    // make sure the jitter timer is cancellable via clearTimers path too
    heartbeatTimer = first as unknown as ReturnType<typeof setInterval>
    function beat(): void {
      if (!acked) {
        // missed ack → drop the socket, the close handler reconnects
        try {
          ws?.terminate()
        } catch {
          /* noop */
        }
        return
      }
      acked = false
      sendJson({ op: 1, d: seq })
    }
  }

  const dispatch = (name: string, data: unknown): void => {
    if (name === 'READY' && data && typeof data === 'object') {
      const d = data as Json
      let found = false
      const presences = Array.isArray(d['presences']) ? (d['presences'] as Json[]) : []
      for (const pres of presences) {
        const u = pres['user']
        if (u && typeof u === 'object' && (u as Json)['id'] === uid) {
          emit(readPresence(pres))
          found = true
        }
      }
      if (!found) {
        // Own aggregated status lives in `sessions` for user accounts.
        const sessions = Array.isArray(d['sessions']) ? (d['sessions'] as Json[]) : []
        const usable = sessions.find((s) => {
          const st = s['status']
          return st != null && st !== 'offline'
        })
        if (usable) emit(readPresence(usable))
        else if (sessions.length) emit(readPresence({ ...sessions[0], status: 'online' }))
        else emit({ status: 'online', customStatus: null, customEmoji: null, activity: null })
      }
    } else if (name === 'SESSIONS_REPLACE' && Array.isArray(data)) {
      const sessions = data as Json[]
      const usable = sessions.find((s) => {
        const st = s['status']
        return st != null && st !== 'offline'
      })
      if (usable) emit(readPresence(usable))
      else if (sessions.length) emit(readPresence({ ...sessions[0], status: 'online' }))
      else emit({ status: 'online', customStatus: null, customEmoji: null, activity: null })
    } else if (name === 'PRESENCE_UPDATE' && data && typeof data === 'object') {
      const d = data as Json
      const u = d['user']
      if (u && typeof u === 'object' && (u as Json)['id'] === uid) emit(readPresence(d))
    }
  }

  const scheduleReconnect = (): void => {
    if (stopped) return
    onPresence({ status: 'offline', customStatus: null, customEmoji: null, activity: null, link: 'connecting' })
    const delay = Math.min(2 ** Math.min(attempt, 5), 30) * 1000 + Math.floor(Math.random() * 1500)
    attempt++
    reconnectTimer = setTimeout(connect, delay)
  }

  function connect(): void {
    if (stopped) return
    try {
      ws = new WebSocket(GATEWAY_URL, { headers: { 'user-agent': USER_AGENT } })
    } catch {
      scheduleReconnect()
      return
    }

    ws.on('message', (raw: WebSocket.RawData) => {
      let msg: Json
      try {
        msg = JSON.parse(raw.toString()) as Json
      } catch {
        return
      }
      if (typeof msg['s'] === 'number') seq = msg['s'] as number
      const op = msg['op']
      if (op === 10) {
        const hb = ((msg['d'] as Json)?.['heartbeat_interval'] as number) ?? 41250
        startHeartbeat(hb)
        identify()
      } else if (op === 11) {
        acked = true
        attempt = 0
      } else if (op === 1) {
        sendJson({ op: 1, d: seq })
      } else if (op === 7 || op === 9) {
        // reconnect / invalid session → drop and reconnect fresh
        try {
          ws?.close()
        } catch {
          /* noop */
        }
      } else if (op === 0 && typeof msg['t'] === 'string') {
        dispatch(msg['t'] as string, msg['d'])
      }
    })

    ws.on('close', () => {
      clearTimers()
      ws = null
      scheduleReconnect()
    })

    ws.on('error', () => {
      // 'close' fires after 'error'; let it handle the reconnect.
    })
  }

  connect()

  return {
    stop(): void {
      stopped = true
      clearTimers()
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      try {
        ws?.close()
      } catch {
        /* noop */
      }
      ws = null
      onPresence({ status: 'offline', customStatus: null, customEmoji: null, activity: null, link: 'offline' })
    },
    setActivities(activities: GatewayActivity[]): void {
      currentActivities = activities
      // Sent now if the socket is up; otherwise the next identify carries them.
      broadcastPresence()
    }
  }
}
