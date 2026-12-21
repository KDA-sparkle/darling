import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

// Large accounts (hundreds of guilds) can need well over 30s to reach 'ready',
// especially when another module holds a gateway session for the same account.
const CONNECT_TIMEOUT_MS = 75000
// guildCreate fires once per guild right after READY (initial guild sync); only
// count a join that happens after this grace window as a real "server join".
const JOIN_GRACE_MS = 15000

/**
 * Connects selfbot clients and counts their activity, emitting one `event`
 * ({ id, kind, at }) per counted action and `status` on link changes. Counts
 * only, message content is never read or stored. Mirrors the Onliner driver.
 */
class StatsTracker extends EventEmitter {
  constructor() {
    super()
    // id -> { id, client, selfId, readyAt }
    this.clients = new Map()
  }

  status(id, link, error = null) {
    this.emit('status', { id, link, error, at: Date.now() })
  }

  // `amount` is 1 for a counted action; for 'voice' it is the elapsed ms of a
  // voice session (a duration, bucketed like a count but formatted as time).
  count(id, kind, guildId = 'dm', guildName = 'Messages privés', amount = 1) {
    this.emit('event', { id, kind, at: Date.now(), guildId: guildId || 'dm', guildName: guildName || 'Messages privés', amount })
  }

  isTracking(id) {
    return this.clients.has(id)
  }

  list() {
    return [...this.clients.keys()]
  }

  async connect(id, token) {
    this.disconnect(id)
    this.status(id, 'connecting')

    const client = new Client({ checkUpdate: false })
    const entry = { id, client, selfId: null, readyAt: 0, voice: null }
    this.clients.set(id, entry)

    let lastDiag = null
    const onDiag = (e) => {
      lastDiag = e && e.message ? e.message : String(e)
    }

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () =>
            reject(
              new Error(
                lastDiag
                  ? `timeout, ${lastDiag}`
                  : 'Discord ne répond pas (timeout). Token expiré, captcha, ou réseau bloqué ?'
              )
            ),
          CONNECT_TIMEOUT_MS
        )
        client.on('error', onDiag)
        client.on('warn', onDiag)
        client.on('shardError', onDiag)
        if (client.ws && typeof client.ws.on === 'function') {
          client.ws.on('close', (code) => {
            lastDiag = `gateway fermée (code ${code})`
          })
        }
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          const base =
            err && err.code === 'TOKEN_INVALID'
              ? 'Token invalide.'
              : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })

      entry.selfId = client.user ? client.user.id : null
      entry.readyAt = Date.now()
      this.status(id, 'online')
      this.attach(entry)
      return { ok: true, tag: client.user ? client.user.tag : null }
    } catch (err) {
      this.status(id, 'error', err.message)
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.clients.delete(id)
      return { ok: false, error: err.message }
    }
  }

  attach(entry) {
    const { client, id } = entry
    const self = entry.selfId

    client.on('error', () => {
      /* transient socket error: keep the process alive */
    })

    const guildOf = (obj) => {
      const g = obj && obj.guild ? obj.guild : null
      return g ? { gid: g.id, gname: g.name || g.id } : { gid: 'dm', gname: 'Messages privés' }
    }

    client.on('messageCreate', (msg) => {
      try {
        const { gid, gname } = guildOf(msg)
        const authorId = msg.author ? msg.author.id : null
        if (authorId && self && authorId === self) {
          this.count(id, 'sent', gid, gname)
          return
        }
        // a message we received in a channel/DM we can see
        this.count(id, 'seen', gid, gname)
        // ping = we are mentioned (directly or via @everyone)
        const m = msg.mentions
        const pinged =
          !!m &&
          ((m.users && typeof m.users.has === 'function' && self && m.users.has(self)) ||
            m.everyone === true)
        if (pinged) this.count(id, 'ping', gid, gname)
      } catch {
        /* ignore malformed event */
      }
    })

    client.on('messageReactionAdd', (reaction, user) => {
      try {
        const msg = reaction ? reaction.message : null
        const { gid, gname } = guildOf(msg)
        const uid = user ? user.id : null
        if (uid && self && uid === self) {
          this.count(id, 'reacted', gid, gname)
          return
        }
        // a reaction added by someone else on one of OUR messages
        const msgAuthor = msg && msg.author ? msg.author.id : null
        if (msgAuthor && self && msgAuthor === self) this.count(id, 'reactionIn', gid, gname)
      } catch {
        /* ignore */
      }
    })

    client.on('guildCreate', (guild) => {
      // ignore the initial guild sync burst that follows READY
      if (Date.now() - entry.readyAt > JOIN_GRACE_MS) {
        this.count(id, 'serverJoin', guild ? guild.id : 'dm', guild ? guild.name : '')
      }
    })

    // ---- voice time: accumulate how long THIS account stays in voice --------
    // entry.voice = { guildId, guildName, since } while a session is open.
    const voiceMeta = (guild) =>
      guild ? { gid: guild.id, gname: guild.name || guild.id } : { gid: 'dm', gname: 'Appel privé' }
    const startVoice = (guild, at) => {
      const { gid, gname } = voiceMeta(guild)
      entry.voice = { guildId: gid, guildName: gname, since: at }
    }
    const endVoice = (at) => {
      if (!entry.voice) return
      const ms = Math.max(0, at - entry.voice.since)
      const { guildId, guildName } = entry.voice
      entry.voice = null
      if (ms >= 1000) this.count(id, 'voice', guildId, guildName, ms) // ignore sub-second blips
    }

    // Seed: if the account is already sitting in a voice channel at connect,
    // start the clock from readyAt rather than missing the session entirely.
    try {
      for (const guild of client.guilds.cache.values()) {
        const vs = guild.members && guild.members.me ? guild.members.me.voice : guild.me ? guild.me.voice : null
        if (vs && vs.channelId) {
          startVoice(guild, entry.readyAt)
          break
        }
      }
    } catch {
      /* cache not ready: just start counting at the next join */
    }

    client.on('voiceStateUpdate', (oldState, newState) => {
      try {
        const uid = (newState && newState.id) || (oldState && oldState.id)
        if (!self || uid !== self) return // only this account's own voice state
        const oldCh = oldState ? oldState.channelId : null
        const newCh = newState ? newState.channelId : null
        if (oldCh === newCh) return // mute/deafen/stream toggle, not a join/leave/move
        const now = Date.now()
        if (entry.voice) endVoice(now) // leaving or moving: close the running session
        if (newCh) startVoice(newState.guild, now) // joining (or move destination): open one
      } catch {
        /* ignore malformed event */
      }
    })
  }

  disconnect(id) {
    const entry = this.clients.get(id)
    if (!entry) return
    // Flush an open voice session so the time spent before stopping is counted.
    try {
      if (entry.voice) {
        const ms = Date.now() - entry.voice.since
        if (ms >= 1000) this.count(id, 'voice', entry.voice.guildId, entry.voice.guildName, ms)
        entry.voice = null
      }
    } catch {
      /* noop */
    }
    try {
      if (entry.client) entry.client.destroy()
    } catch {
      /* noop */
    }
    this.clients.delete(id)
    this.status(id, 'offline')
  }

  stopAll() {
    for (const id of [...this.clients.keys()]) this.disconnect(id)
  }
}

export default StatsTracker
