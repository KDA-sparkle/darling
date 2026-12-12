import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const GIF_LINK = /(https?:\/\/\S+\.gif(\?\S*)?)|(https?:\/\/(tenor\.com|giphy\.com|media\.tenor\.com|media\.giphy\.com)\/\S+)/i

/**
 * Keeps ONE selfbot account connected and forwards any message carrying a GIF
 * link (tenor/giphy/*.gif) or a .gif attachment to a chosen channel.
 * Emits 'status', 'log', 'count'.
 */
class GifForwardDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      enabled: true,
      forwardChannelId: '',
      includeAttachments: true,
      includeSource: true,
      ignoredChannelIds: []
    }
    this._onCreate = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
  }

  findGifs(message) {
    const out = []
    const content = message.content || ''
    const m = content.match(GIF_LINK)
    if (m) out.push(m[0])
    if (this.config.includeAttachments && message.attachments) {
      for (const att of message.attachments.values()) {
        const name = (att.name || '').toLowerCase()
        const ct = (att.contentType || '').toLowerCase()
        if (name.endsWith('.gif') || ct.includes('gif')) out.push(att.url)
      }
    }
    return out
  }

  async forward(message, gifs) {
    const targetId = (this.config.forwardChannelId || '').trim()
    if (!/^\d{5,25}$/.test(targetId)) return { ok: false, error: 'Salon cible invalide' }
    try {
      const channel = await this.client.channels.fetch(targetId)
      if (!channel || typeof channel.send !== 'function') return { ok: false, error: 'Salon introuvable' }
      let text = gifs.join('\n')
      if (this.config.includeSource) {
        const where = message.guild
          ? `${message.guild.name} · #${message.channel && message.channel.name ? message.channel.name : '?'}`
          : 'MP'
        const who = message.author ? message.author.tag || message.author.username : '?'
        text = `${text}\n-# via ${who} · ${where}`
      }
      await channel.send(text)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) }
    }
  }

  attach() {
    this.detach()
    const me = this.client.user ? this.client.user.id : null
    this._onCreate = async (message) => {
      try {
        if (!this.config.enabled) return
        if (!message.author || message.author.id === me) return
        const channelId = message.channel ? message.channel.id : null
        if (channelId && this.config.ignoredChannelIds.includes(channelId)) return
        if (channelId && channelId === (this.config.forwardChannelId || '').trim()) return
        const gifs = this.findGifs(message)
        if (!gifs.length) return
        const r = await this.forward(message, gifs)
        if (r.ok) {
          this.emit('count')
          this.log('ok', `GIF transféré (${gifs.length})`)
        } else {
          this.log('error', `transfert : ${r.error}`)
        }
      } catch {
        /* noop */
      }
    }
    this.client.on('messageCreate', this._onCreate)
  }

  detach() {
    if (!this.client) return
    if (this._onCreate) this.client.off('messageCreate', this._onCreate)
    this._onCreate = null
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

export default GifForwardDriver
