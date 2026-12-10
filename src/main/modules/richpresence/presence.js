import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

// A large account can need well over 30s to reach 'ready'.
const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and shows a custom activity on it.
 * Only touches presence (setPresence) — never the account's profile fields.
 * Emits: 'status' { link, tag, error }, 'log' { level, text, at }.
 */
class PresenceDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.id = null
    this.config = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  /** Build the activities array Discord expects from our config. */
  activities(config) {
    if (!config || !config.name) return []
    const activity = { name: config.name, type: config.type || 'PLAYING' }
    // STREAMING needs a twitch/youtube url to render the purple card for others.
    if (config.type === 'STREAMING' && config.url) activity.url = config.url
    if (config.details) activity.details = config.details
    if (config.state) activity.state = config.state
    return [activity]
  }

  async apply(config) {
    this.config = config
    if (!this.isOnline()) return
    const status = ['online', 'idle', 'dnd', 'invisible'].includes(config.status)
      ? config.status
      : 'online'
    try {
      await this.client.user.setPresence({ status, activities: this.activities(config) })
      this.log('ok', `présence appliquée : ${config.type} « ${config.name} »`)
    } catch (err) {
      this.log('warn', `présence échouée : ${err && err.message ? err.message : err}`)
    }
  }

  async connect(id, token, config) {
    this.disconnect()
    this.id = id
    this.config = config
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
          () =>
            reject(
              new Error(
                lastDiag
                  ? `timeout — ${lastDiag}`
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
            err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base} — ${lastDiag}` : base))
        })
      })

      const tag = client.user ? client.user.tag : null
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)

      // Re-apply the presence whenever the gateway resumes, so it survives drops.
      client.on('ready', () => void this.apply(this.config))
      await this.apply(config)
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

export default PresenceDriver
