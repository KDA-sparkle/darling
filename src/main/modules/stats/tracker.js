import { EventEmitter } from 'node:events'
import { hub } from '../../selfbot/hub.js'

// Shared-login consumer id for the hub (one gateway per account, shared).
const CONSUMER = 'stats'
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

    const entry = { id, client: null, selfId: null, readyAt: 0, voice: null, listeners: [] }
    this.clients.set(id, entry)

    // Share the account's ONE gateway via the hub instead of opening our own:
    // several scripts each opening a login for the same token gets it reset.
    const r = await hub.acquire(id, CONSUMER, token)

    // Stopped while connecting: don't attach to a ghost.
    if (this.clients.get(id) !== entry) {
      // A newer connect() for this account owns the hold: releasing would drop it.
      if (r.ok && !this.clients.has(id)) {
        try {
          hub.release(id, CONSUMER)
        } catch {
          /* noop */
        }
      }
      return { ok: false, error: 'aborted' }
    }

    if (!r.ok || !r.client) {
      this.status(id, 'error', r.error || 'connexion échouée')
      this.clients.delete(id)
      try {
        hub.release(id, CONSUMER)
      } catch {
        /* noop */
      }
      return { ok: false, error: r.error }
    }

    const client = r.client
    entry.client = client
    entry.selfId = client.user ? client.user.id : null
    entry.readyAt = Date.now()
    this.status(id, 'online')
    this.attach(entry)
    return { ok: true, tag: client.user ? client.user.tag : null }
  }

  attach(entry) {
    const { client, id } = entry
    const self = entry.selfId

    // The client is SHARED (owned by the hub), so track every listener we add
    // and remove exactly those on disconnect; never destroy the client here.
    const on = (event, fn) => {
      client.on(event, fn)
      entry.listeners.push([event, fn])
    }

    const guildOf = (obj) => {
      const g = obj && obj.guild ? obj.guild : null
      return g ? { gid: g.id, gname: g.name || g.id } : { gid: 'dm', gname: 'Messages privés' }
    }

    on('messageCreate', (msg) => {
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

    on('messageReactionAdd', (reaction, user) => {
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

    on('guildCreate', (guild) => {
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

    on('voiceStateUpdate', (oldState, newState) => {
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
    // Remove exactly the listeners we attached; the shared client lives on for
    // any other script still using this account.
    try {
      if (entry.client && entry.listeners) {
        for (const [event, fn] of entry.listeners) {
          try {
            entry.client.off(event, fn)
          } catch {
            /* noop */
          }
        }
      }
    } catch {
      /* noop */
    }
    entry.listeners = []
    this.clients.delete(id)
    try {
      hub.release(id, CONSUMER)
    } catch {
      /* noop */
    }
    this.status(id, 'offline')
  }

  stopAll() {
    for (const id of [...this.clients.keys()]) this.disconnect(id)
  }
}

export default StatsTracker
