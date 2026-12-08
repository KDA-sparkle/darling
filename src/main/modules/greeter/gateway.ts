// Minimal Discord *bot* gateway client (encoding=json, no zlib) built on `ws`.
// Just enough to stay connected with the GUILD_MEMBERS privileged intent and
// surface GUILD_MEMBER_ADD so the welcome module can greet new arrivals. It
// also tracks guild names + approximate member counts from GUILD_CREATE so the
// {server}/{count} placeholders and the picker have data to show.
import WebSocket from 'ws'

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json'

// GUILDS (1<<0) | GUILD_MEMBERS (1<<1). GUILD_MEMBERS is privileged and must be
// enabled in the application's settings on the Discord developer portal.
const INTENTS = (1 << 0) | (1 << 1)

type Json = Record<string, unknown>

export interface MemberAdd {
  guildId: string
  userId: string
  username: string
  globalName: string | null
  memberCount: number | null
}

export interface GuildInfo {
  id: string
  name: string
  icon: string | null
  memberCount: number | null
}

export interface BotGatewayHandlers {
  onReady?: (self: { id: string; username: string }) => void
  onGuilds?: (guilds: GuildInfo[]) => void
  onMemberAdd?: (m: MemberAdd) => void
  onStatus?: (link: 'live' | 'connecting' | 'offline', detail?: string) => void
}

export interface BotGateway {
  stop(): void
}

export function startBotGateway(token: string, handlers: BotGatewayHandlers): BotGateway {
  let stopped = false
  let ws: WebSocket | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let jitterTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let seq: number | null = null
  let acked = true
  let attempt = 0

  // guildId → approximate member count, kept fresh from GUILD_CREATE so a
  // member-add can report {count} without an extra REST call.
  const counts = new Map<string, number>()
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
      if (count != null) counts.set(id, count)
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
        counts.delete(id)
        handlers.onGuilds?.(Array.from(guilds.values()))
      }
    } else if (name === 'GUILD_MEMBER_ADD') {
      const guildId = typeof d['guild_id'] === 'string' ? (d['guild_id'] as string) : null
      const user = d['user'] as Json | undefined
      if (!guildId || !user || typeof user['id'] !== 'string') return
      const prev = counts.get(guildId)
      const next = prev != null ? prev + 1 : null
      if (next != null) {
        counts.set(guildId, next)
        const g = guilds.get(guildId)
        if (g) g.memberCount = next
      }
      handlers.onMemberAdd?.({
        guildId,
        userId: user['id'] as string,
        username: String(user['username'] ?? 'membre'),
        globalName:
          typeof user['global_name'] === 'string' ? (user['global_name'] as string) : null,
        memberCount: next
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

    ws.on('close', (code: number) => {
      clearTimers()
      ws = null
      // 4014 = disallowed intents (privileged GUILD_MEMBERS not enabled in the
      // portal). Surface it instead of looping silently; still try again.
      if (code === 4014) handlers.onStatus?.('offline', 'intents-privilegies-desactives')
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
