// Minimal Discord *bot* gateway client (encoding=json, no zlib) for the Ticket
// module. It stays connected with the (non-privileged) GUILDS intent and surfaces
// INTERACTION_CREATE for message-component (button) clicks so the module can open
// or close ticket channels. Component interactions are NOT gated by a privileged
// intent, so no portal toggle is required — but the bot must NOT have an
// "Interactions Endpoint URL" set in the dev portal, otherwise Discord delivers
// interactions over HTTP instead of the gateway.
import WebSocket from 'ws'

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json'

// GUILDS (1<<0) only. Enough to receive GUILD_CREATE (names) + interactions.
const INTENTS = 1 << 0

type Json = Record<string, unknown>

export interface TicketInteraction {
  id: string
  token: string
  appId: string
  guildId: string | null
  channelId: string | null
  customId: string
  userId: string
  username: string
}

export interface GuildInfo {
  id: string
  name: string
  icon: string | null
  memberCount: number | null
}

export interface TicketGatewayHandlers {
  onReady?: (self: { id: string; username: string }) => void
  onGuilds?: (guilds: GuildInfo[]) => void
  onInteraction?: (i: TicketInteraction) => void
  onStatus?: (link: 'live' | 'connecting' | 'offline', detail?: string) => void
}

export interface TicketGateway {
  stop(): void
}

export function startTicketGateway(token: string, handlers: TicketGatewayHandlers): TicketGateway {
  let stopped = false
  let ws: WebSocket | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let jitterTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let seq: number | null = null
  let acked = true
  let attempt = 0

  const guilds = new Map<string, GuildInfo>()

  const clearTimers = (): void => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
    if (jitterTimer) {
      clearTimeout(jitterTimer)
      jitterTimer = null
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
    sendJson({
      op: 2,
      d: {
        token,
        intents: INTENTS,
        properties: { os: 'linux', browser: 'darling', device: 'darling' },
        compress: false,
        large_threshold: 50,
        presence: { status: 'online', since: 0, activities: [], afk: false }
      }
    })
  }

  const startHeartbeat = (intervalMs: number): void => {
    clearTimers()
    acked = true
    const beat = (): void => {
      if (!acked) {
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
    jitterTimer = setTimeout(() => {
      beat()
      heartbeatTimer = setInterval(beat, intervalMs)
    }, Math.floor(intervalMs * Math.random()))
  }

  const dispatch = (name: string, data: unknown): void => {
    if (!data || typeof data !== 'object') return
    const d = data as Json
    if (name === 'READY') {
      const u = d['user'] as Json | undefined
      if (u && typeof u['id'] === 'string') {
        handlers.onReady?.({ id: u['id'] as string, username: String(u['username'] ?? 'bot') })
      }
      handlers.onStatus?.('live')
    } else if (name === 'GUILD_CREATE') {
      const id = typeof d['id'] === 'string' ? (d['id'] as string) : null
      if (!id) return
      const count = typeof d['member_count'] === 'number' ? (d['member_count'] as number) : null
      guilds.set(id, {
        id,
        name: typeof d['name'] === 'string' ? (d['name'] as string) : id,
        icon: typeof d['icon'] === 'string' ? (d['icon'] as string) : null,
        memberCount: count
      })
      handlers.onGuilds?.(Array.from(guilds.values()))
    } else if (name === 'GUILD_DELETE') {
      const id = typeof d['id'] === 'string' ? (d['id'] as string) : null
      if (id && d['unavailable'] !== true) {
        guilds.delete(id)
        handlers.onGuilds?.(Array.from(guilds.values()))
      }
    } else if (name === 'INTERACTION_CREATE') {
      // Only message-component interactions (type 3 = buttons/selects).
      if (Number(d['type']) !== 3) return
      const data2 = d['data'] as Json | undefined
      const customId = typeof data2?.['custom_id'] === 'string' ? (data2['custom_id'] as string) : ''
      if (!customId) return
      const member = d['member'] as Json | undefined
      const user = (member?.['user'] as Json | undefined) ?? (d['user'] as Json | undefined)
      if (!user || typeof user['id'] !== 'string') return
      handlers.onInteraction?.({
        id: String(d['id']),
        token: String(d['token']),
        appId: String(d['application_id']),
        guildId: typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null,
        channelId: typeof d['channel_id'] === 'string' ? (d['channel_id'] as string) : null,
        customId,
        userId: user['id'] as string,
        username: String(user['username'] ?? 'membre')
      })
    }
  }

  const scheduleReconnect = (): void => {
    if (stopped) return
    handlers.onStatus?.('connecting')
    const delay = Math.min(2 ** Math.min(attempt, 5), 30) * 1000 + Math.floor(Math.random() * 1500)
    attempt++
    reconnectTimer = setTimeout(connect, delay)
  }

  function connect(): void {
    if (stopped) return
    try {
      ws = new WebSocket(GATEWAY_URL)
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
      // 'close' fires after 'error'; let it drive the reconnect.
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
      handlers.onStatus?.('offline')
    }
  }
}
