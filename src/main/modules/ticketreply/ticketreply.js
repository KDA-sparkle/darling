import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and, when a new channel is created in a
 * watched server and looks like a ticket, waits then posts a canned reply.
 * Emits: 'status', 'log', 'replied' ({guild, channel, at}).
 */
class TicketReplyDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this._onCreate = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    this._onCreate = (ch) => this.onChannelCreate(ch)
    this.client.on('channelCreate', this._onCreate)
  }

  detach() {
    if (this.client && this._onCreate) this.client.off('channelCreate', this._onCreate)
    this._onCreate = null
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

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  listGuilds() {
    if (!this.isOnline()) return []
    try {
      return [...this.client.guilds.cache.values()].map((g) => ({ id: String(g.id), name: g.name }))
    } catch {
      return []
    }
  }

  async onChannelCreate(channel) {
    try {
      const c = this.config
      if (!this.enabled || !c || !this.isOnline()) return
      if (!channel || !channel.guild) return
      const guildId = String(channel.guild.id)
      if (!Array.isArray(c.servers) || !c.servers.includes(guildId)) return

      const parentId = String(c.parentId || '').trim()
      if (parentId) {
        if (String(channel.parentId || '') !== parentId) return
      } else {
        const needle = String(c.nameContains || 'ticket').toLowerCase()
        if (needle && !String(channel.name || '').toLowerCase().includes(needle)) return
      }

      if (typeof channel.send !== 'function') return

      const wait = Math.max(0, Math.min(30, Number(c.typingSeconds) || 0))
      try {
        if (wait > 0 && typeof channel.sendTyping === 'function') await channel.sendTyping()
        if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000))
      } catch {
        /* noop */
      }

      await channel.send(c.message || 'Hello, how can I help you?')
      this.emit('replied', {
        guild: channel.guild.name || guildId,
        channel: channel.name || String(channel.id),
        at: Date.now()
      })
    } catch (err) {
      this.log('warn', `ticket : ${err && err.message ? err.message : err}`)
    }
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
      const tag = client.user ? client.user.tag : null
      this.attach()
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

export default TicketReplyDriver
