import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and deletes YOUR OWN messages a set number
 * of seconds after they are sent, with a global delay and optional per-channel
 * overrides. Emits: 'status', 'log', 'deleted', 'pending'.
 */
class AutoDeleteDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this._msg = null
    this._timers = new Set()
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
    this.clearTimers()
    this.client = null
  }

  clearTimers() {
    for (const tm of this._timers) clearTimeout(tm)
    this._timers.clear()
    this.emit('pending', 0)
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled(on) {
    this.enabled = !!on
    if (!this.enabled) this.clearTimers()
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  // Delay (seconds) for a channel: a per-channel override wins over the global.
  delayFor(channelId) {
    const c = this.config
    if (!c) return 0
    const ov = (c.overrides || []).find((o) => o.channelId === channelId)
    if (ov) return Math.max(0, Number(ov.seconds) || 0)
    return Math.max(0, Number(c.seconds) || 0)
  }

  onMessage(msg) {
    try {
      const c = this.config
      if (!this.enabled || !c || !this.isOnline()) return
      if (!msg || !msg.author) return
      if (msg.author.id !== this.client.user.id) return
      if (c.keepAttachments && msg.attachments && msg.attachments.size > 0) return
      const channelId = msg.channel && msg.channel.id
      if (!channelId) return
      const secs = this.delayFor(channelId)
      if (secs <= 0) return

      const preview = String(msg.content || (msg.attachments && msg.attachments.size ? '[pièce jointe]' : '')).slice(0, 80)
      const tm = setTimeout(() => {
        this._timers.delete(tm)
        this.emit('pending', this._timers.size)
        msg
          .delete()
          .then(() => {
            this.emit('deleted', { channelId, preview, seconds: secs, at: Date.now() })
          })
          .catch((err) => {
            this.log('warn', `suppression échouée : ${err && err.message ? err.message : err}`)
          })
      }, secs * 1000)
      this._timers.add(tm)
      this.emit('pending', this._timers.size)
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
    this.clearTimers()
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

export default AutoDeleteDriver
