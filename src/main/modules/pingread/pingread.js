import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const API = 'https://discord.com/api/v9'

/**
 * Keeps ONE selfbot account connected and marks a channel as read as soon as you
 * are pinged there (direct mention, or @everyone/@here if enabled), within the
 * configured scope. Emits: 'status', 'log', 'read'.
 */
class PingReadDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this._msg = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    this._msg = (m) => this.onMessage(m)
    this.client.on('messageCreate', this._msg)
  }

  detach() {
    if (this.client && this._msg) this.client.off('messageCreate', this._msg)
    this._msg = null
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

  // Mark a channel's latest message as read via the private ack endpoint.
  async ack(channelId, messageId) {
    try {
      await fetch(`${API}/channels/${channelId}/messages/${messageId}/ack`, {
        method: 'POST',
        headers: { authorization: this.client.token, 'content-type': 'application/json' },
        body: JSON.stringify({ token: null })
      })
      return true
    } catch (err) {
      this.log('warn', `ack échoué : ${err && err.message ? err.message : err}`)
      return false
    }
  }

  async onMessage(msg) {
    try {
      const c = this.config
      if (!this.enabled || !c || !this.isOnline()) return
      if (!msg || !msg.guild || !msg.author) return
      if (msg.author.id === this.client.user.id) return

      let pinged = false
      try {
        pinged = msg.mentions && msg.mentions.has ? msg.mentions.has(this.client.user) : false
      } catch {
        pinged = false
      }
      if (!pinged && c.includeEveryone && msg.mentions && msg.mentions.everyone) pinged = true
      if (!pinged) return

      const guildId = String(msg.guild.id)
      const channelId = String(msg.channel.id)
      const inScope =
        c.all ||
        (Array.isArray(c.servers) && c.servers.includes(guildId)) ||
        (Array.isArray(c.channels) && c.channels.includes(channelId))
      if (!inScope) return

      const ok = await this.ack(channelId, msg.id)
      if (ok) {
        this.emit('read', {
          guild: msg.guild.name || guildId,
          author: msg.author.username || String(msg.author.id),
          at: Date.now(),
          guildId,
          channelId,
          messageId: String(msg.id)
        })
      }
    } catch (err) {
      this.log('warn', `message : ${err && err.message ? err.message : err}`)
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

export default PingReadDriver
