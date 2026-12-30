import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { classifyResponse, verdictText } from '../../auth/classify'

const CONNECT_TIMEOUT_MS = 75000
const API = 'https://discord.com/api/v9'

/**
 * Keeps ONE selfbot account connected (to validate the token and read the tag)
 * and rotates the account's active server tag through a list on a timer.
 * The tag change is a REST PUT /users/@me/clan with the raw user token.
 * Emits 'status', 'log', 'running', 'index'.
 */
class GuildTagDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.token = null
    this.config = { enabled: false, intervalSeconds: 3600, tags: [] }
    this.timer = null
    this.running = false
    this.index = 0
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
    if (!Array.isArray(this.config.tags)) this.config.tags = []
  }

  async applyTag(guildId) {
    if (!this.token) return { ok: false, error: 'Compte non connecté' }
    const gid = guildId == null ? null : String(guildId)
    try {
      const res = await fetch(`${API}/users/@me/clan`, {
        method: 'PUT',
        headers: {
          Authorization: this.token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          identity_guild_id: gid,
          identity_enabled: gid != null
        })
      })
      if (res.ok) return { ok: true }
      // Le message de Discord ne sert que pour un refus précis (400, ou 403 qui en a un).
      const copy = res.status === 400 || res.status === 403 ? res.clone() : null
      const verdict = await classifyResponse(res)
      // Un 401 nu peut aussi venir d'un token mort depuis la connexion : ne rien affirmer.
      if (res.status === 401 && verdict.kind === 'RESTRICTED') return { ok: false, error: 'Accès refusé par Discord (HTTP 401). Si ça continue, reconnecte le compte.' }
      const body = copy && verdict.kind !== 'BLOCKED' ? await copy.json().catch(() => null) : null
      return { ok: false, error: (body && body.message) || verdictText(verdict) }
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) }
    }
  }

  async applyIndex(i) {
    const tags = this.config.tags || []
    if (!tags.length) return { ok: false, error: 'Aucun tag configuré' }
    const idx = ((i % tags.length) + tags.length) % tags.length
    const tag = tags[idx]
    const r = await this.applyTag(tag.guildId)
    if (r.ok) {
      this.index = idx
      this.emit('index', idx)
      this.log('love', `tag appliqué : ${tag.name || tag.guildId} ♥`)
    } else {
      this.log('error', `tag ${tag.name || tag.guildId} : ${r.error}`)
    }
    return r
  }

  start() {
    this.stop()
    const tags = this.config.tags || []
    if (!tags.length) {
      this.log('warn', 'aucun tag à faire tourner')
      return
    }
    this.running = true
    this.emit('running', true)
    const interval = Math.max(60, Number(this.config.intervalSeconds) || 3600) * 1000
    void this.applyIndex(this.index)
    this.timer = setInterval(() => {
      void this.applyIndex(this.index + 1)
    }, interval)
    this.log('ok', `rotation démarrée (toutes les ${Math.round(interval / 1000)}s)`)
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.running) {
      this.running = false
      this.emit('running', false)
      this.log('warn', 'rotation arrêtée')
    }
  }

  // Hub mode: the shared client is handed in from outside, not created here. The
  // tag change is a REST call with the raw user token, read off the client.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.token = client && client.token ? client.token : null
  }

  dropClient() {
    this.stop()
    this.token = null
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
      const tag = client.user ? client.user.tag : null
      this.token = token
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
    this.stop()
    this.token = null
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

export default GuildTagDriver
