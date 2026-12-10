import { EventEmitter } from 'node:events'
import WebSocket from 'ws'

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json'

// Discord activity type ids.
const ACTIVITY_TYPE = { PLAYING: 0, STREAMING: 1, LISTENING: 2, WATCHING: 3, COMPETING: 5 }

// Close codes after which retrying is pointless (bad token, bad intents, etc.).
const FATAL_CLOSE = new Set([4004, 4010, 4011, 4012, 4013, 4014])

/**
 * Keeps Discord BOT tokens connected to the gateway with only one purpose:
 * make the bot show up ONLINE (green dot) with an optional activity, while the
 * app is running. We send IDENTIFY with intents:0 (no event subscriptions) and
 * a heartbeat loop, nothing else. Notifications still go out over REST.
 *
 * One socket per bot id. Emits 'online' { id } and 'offline' { id, reason }.
 */
class BotGateway extends EventEmitter {
  constructor() {
    super()
    this.conns = new Map() // id -> connection record
  }

  isOnline(id) {
    const c = this.conns.get(id)
    return !!(c && c.online)
  }

  /** presence = { text, type ('WATCHING'…), status ('online'…) } */
  connect(id, token, presence) {
    this.disconnect(id)
    const rec = {
      id,
      token,
      presence: presence || null,
      ws: null,
      seq: null,
      hb: null,
      acked: true,
      online: false,
      closed: false,
      backoff: 1000
    }
    this.conns.set(id, rec)
    this.open(rec)
  }

  buildPresence(presence) {
    const status = ['online', 'idle', 'dnd', 'invisible'].includes(presence?.status)
      ? presence.status
      : 'online'
    const activities = []
    if (presence && presence.text) {
      const act = { name: presence.text, type: ACTIVITY_TYPE[presence.type] ?? ACTIVITY_TYPE.WATCHING }
      // STREAMING only renders (purple) with a twitch/youtube url.
      if (act.type === ACTIVITY_TYPE.STREAMING && presence.url) act.url = presence.url
      activities.push(act)
    }
    return { since: null, activities, status, afk: false }
  }

  open(rec) {
    let ws
    try {
      this.emit('log', { id: rec.id, level: 'info', text: 'connexion au gateway…' })
      ws = new WebSocket(GATEWAY_URL)
    } catch (err) {
      this.emit('log', {
        id: rec.id,
        level: 'error',
        text: `ouverture WebSocket échouée : ${err && err.message ? err.message : err}`
      })
      this.scheduleReconnect(rec)
      return
    }
    rec.ws = ws

    ws.on('message', (raw) => {
      let payload
      try {
        payload = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (typeof payload.s === 'number') rec.seq = payload.s

      if (payload.op === 10) {
        // HELLO → start heartbeat + identify
        const interval = payload.d.heartbeat_interval
        rec.acked = true
        rec.hb = setInterval(() => {
          if (!rec.acked) {
            // zombie connection → force a reconnect
            try {
              ws.terminate()
            } catch {
              /* noop */
            }
            return
          }
          rec.acked = false
          this.send(rec, { op: 1, d: rec.seq })
        }, interval)
        // first heartbeat with jitter
        setTimeout(() => this.send(rec, { op: 1, d: rec.seq }), Math.floor(interval * Math.random()))
        this.send(rec, {
          op: 2,
          d: {
            token: rec.token,
            intents: 0,
            properties: { os: 'linux', browser: 'Darling', device: 'Darling' },
            presence: this.buildPresence(rec.presence)
          }
        })
      } else if (payload.op === 11) {
        rec.acked = true
      } else if (payload.op === 1) {
        this.send(rec, { op: 1, d: rec.seq })
      } else if (payload.op === 7 || payload.op === 9) {
        // reconnect / invalid session
        try {
          ws.close()
        } catch {
          /* noop */
        }
      } else if (payload.op === 0 && payload.t === 'READY') {
        rec.online = true
        rec.backoff = 1000
        this.emit('online', { id: rec.id })
      }
    })

    ws.on('close', (code) => {
      this.clearHb(rec)
      const wasOnline = rec.online
      rec.online = false
      if (wasOnline) this.emit('offline', { id: rec.id, reason: `code ${code}` })
      if (rec.closed) return
      if (FATAL_CLOSE.has(code)) {
        this.emit('offline', { id: rec.id, reason: `fatal (${code})`, fatal: true })
        return
      }
      this.scheduleReconnect(rec)
    })

    ws.on('error', () => {
      /* 'close' will follow and handle reconnect */
    })
  }

  send(rec, obj) {
    try {
      if (rec.ws && rec.ws.readyState === WebSocket.OPEN) rec.ws.send(JSON.stringify(obj))
    } catch {
      /* noop */
    }
  }

  clearHb(rec) {
    if (rec.hb) {
      clearInterval(rec.hb)
      rec.hb = null
    }
  }

  scheduleReconnect(rec) {
    if (rec.closed) return
    const delay = Math.min(rec.backoff, 60000)
    rec.backoff = Math.min(rec.backoff * 2, 60000)
    setTimeout(() => {
      if (!rec.closed && this.conns.get(rec.id) === rec) this.open(rec)
    }, delay)
  }

  /** Change the shown activity/status without dropping the connection. */
  updatePresence(id, presence) {
    const rec = this.conns.get(id)
    if (!rec) return
    rec.presence = presence
    this.send(rec, { op: 3, d: this.buildPresence(presence) })
  }

  disconnect(id) {
    const rec = this.conns.get(id)
    if (!rec) return
    rec.closed = true
    this.clearHb(rec)
    try {
      rec.ws?.close()
    } catch {
      /* noop */
    }
    this.conns.delete(id)
  }

  disconnectAll() {
    for (const id of [...this.conns.keys()]) this.disconnect(id)
  }
}

export default BotGateway
