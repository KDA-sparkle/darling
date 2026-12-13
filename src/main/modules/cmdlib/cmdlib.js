import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and, while collecting, watches YOUR OWN
 * outgoing messages for ones that start with a configured prefix and reports
 * them so they can be saved to the command library. Emits 'status', 'log',
 * 'collect' ({command}).
 */
class CmdLibDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.collecting = false
    this._msg = null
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
    this.collecting = !!on
  }

  prefixes() {
    const raw = (this.config && this.config.prefixes) || ''
    return String(raw)
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
  }

  attach() {
    this.detach()
    const client = this.client
    if (!client) return
    this._msg = (message) => {
      try {
        if (!this.collecting || !this.isOnline()) return
        if (!message.author || message.author.id !== client.user.id) return
        const content = (message.content || '').trim()
        if (!content) return
        const prefixes = this.prefixes()
        if (prefixes.length && !prefixes.some((p) => content.startsWith(p))) return
        // Keep the first line, cap length.
        const command = content.split('\n')[0].slice(0, 200)
        this.emit('collect', { command })
      } catch {
        /* noop */
      }
    }
    client.on('messageCreate', this._msg)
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

export default CmdLibDriver
