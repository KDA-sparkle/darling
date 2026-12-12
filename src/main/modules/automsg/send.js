import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and sends a message to a channel on
 * demand. The repeat timers live in the module (main) so they survive config
 * edits; this driver only connects and sends one message.
 * Emits 'status', 'log'.
 */
class AutoMsgDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  async send(channelId, message) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    try {
      const ch =
        this.client.channels.cache.get(String(channelId)) ||
        (await this.client.channels.fetch(String(channelId)).catch(() => null))
      if (!ch || typeof ch.send !== 'function') return { ok: false, error: 'Salon introuvable ou non textuel' }
      await ch.send(String(message))
      return { ok: true }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      return { ok: false, error: msg }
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.client = client
  }

  dropClient() {
    this.client = null
  }

  disconnect() {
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

export default AutoMsgDriver
