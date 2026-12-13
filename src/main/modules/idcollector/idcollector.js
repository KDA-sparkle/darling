import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and, while enabled, records the unique
 * user IDs it SEES: message authors, mentioned users and members who join.
 * Observation-only. Emits 'status', 'log', 'hit' ({id, source, at}).
 */
class IdCollectorDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.enabled = false
    this.seen = new Set()
    this._msg = null
    this._join = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  seedIds(ids) {
    this.seen = new Set((ids || []).map((x) => String(x)))
  }

  resetIds() {
    this.seen = new Set()
  }

  guildAllowed(guildId) {
    const want = String((this.config && this.config.guildId) || '').trim()
    if (!want) return true
    return String(guildId || '') === want
  }

  // `message` = the message the id was seen in (absent for joins).
  record(user, source, message) {
    if (!user) return
    const c = this.config || {}
    if (c.skipBots && user.bot) return
    const id = String(user.id)
    if (this.seen.has(id)) return
    this.seen.add(id)
    const ref = message
      ? {
          guildId: message.guild ? String(message.guild.id) : null,
          channelId: String(message.channel ? message.channel.id : message.channelId || ''),
          messageId: String(message.id)
        }
      : {}
    this.emit('hit', { id, source, at: Date.now(), ...ref })
  }

  attach() {
    this.detach()
    const client = this.client
    if (!client) return

    this._msg = (message) => {
      try {
        if (!this.enabled) return
        const c = this.config || {}
        const gid = message.guild ? message.guild.id : null
        if (!this.guildAllowed(gid)) return
        if (c.fromMessages && message.author) this.record(message.author, 'message', message)
        if (c.fromMentions && message.mentions && message.mentions.users) {
          for (const u of message.mentions.users.values()) this.record(u, 'mention', message)
        }
      } catch {
        /* noop */
      }
    }

    this._join = (member) => {
      try {
        if (!this.enabled) return
        const c = this.config || {}
        if (!c.fromJoins) return
        const gid = member.guild ? member.guild.id : null
        if (!this.guildAllowed(gid)) return
        this.record(member.user || member, 'join')
      } catch {
        /* noop */
      }
    }

    client.on('messageCreate', this._msg)
    client.on('guildMemberAdd', this._join)
  }

  detach() {
    if (this.client) {
      if (this._msg) this.client.off('messageCreate', this._msg)
      if (this._join) this.client.off('guildMemberAdd', this._join)
    }
    this._msg = null
    this._join = null
  }

  useClient(client) {
    this.dropClient()
    this.client = client
    this.attach()
  }

  dropClient() {
    this.detach()
    this.client = null
  }

  async connect(token) {
    this.disconnect()
    this.emit('status', { link: 'connecting', tag: null, error: null })
    const client = new Client({ checkUpdate: false })
    this.client = client
    let lastDiag = null
    const onDiag = (e) => {
      lastDiag = e && e.message ? e.message : String(e)
    }
    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(lastDiag ? `timeout, ${lastDiag}` : 'Discord ne répond pas (timeout).')),
          CONNECT_TIMEOUT_MS
        )
        client.on('error', onDiag)
        client.on('warn', onDiag)
        client.on('shardError', onDiag)
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          const base = err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })
      this.attach()
      const tag = client.user ? client.user.tag : null
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)
      return { ok: true, tag }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.emit('status', { link: 'error', tag: null, error: msg })
      this.log('error', msg)
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.client = null
      return { ok: false, error: msg }
    }
  }

  disconnect() {
    this.detach()
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.emit('status', { link: 'offline', tag: null, error: null })
  }
}

export default IdCollectorDriver
