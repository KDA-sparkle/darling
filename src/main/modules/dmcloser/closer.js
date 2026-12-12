import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and, while enabled, closes (or blocks)
 * incoming DMs from a managed list of users. Emits 'status', 'closed', 'log'.
 */
class DmCloserDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.action = 'close'
    this.ids = new Set()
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.attach()
  }

  dropClient() {
    this.detach()
    this.client = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  setAction(action) {
    this.action = action === 'block' ? 'block' : 'close'
  }

  setIds(arr) {
    this.ids = new Set((arr || []).map((x) => String(x)))
  }

  async resolveName(id) {
    if (!this.isOnline()) return null
    try {
      const u = await this.client.users.fetch(String(id))
      return u.username || null
    } catch {
      return null
    }
  }

  async apply(userId, channel) {
    if (!this.isOnline()) return false
    try {
      if (this.action === 'block') {
        await this.client.relationships.addBlocked(String(userId))
        this.log('ok', `bloqué : ${userId}`)
      } else {
        let ch = channel
        if (!ch) {
          const u = await this.client.users.fetch(String(userId))
          ch = await u.createDM()
        }
        if (ch && typeof ch.delete === 'function') await ch.delete()
        this.log('ok', `DM fermé : ${userId}`)
      }
      this.emit('closed', { userId: String(userId) })
      return true
    } catch (err) {
      this.log('warn', `échec (${this.action}) ${userId} : ${err && err.message ? err.message : err}`)
      return false
    }
  }

  async onMessage(msg) {
    try {
      if (!this.enabled || !this.isOnline() || !msg || !msg.author) return
      if (msg.author.id === this.client.user.id) return
      const isDM = String(msg.channel && msg.channel.type).toUpperCase() === 'DM'
      if (!isDM) return
      if (!this.ids.has(String(msg.author.id))) return
      await this.apply(msg.author.id, msg.channel)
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

export default DmCloserDriver
