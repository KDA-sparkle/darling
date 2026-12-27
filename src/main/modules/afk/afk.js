import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected. While AFK is on, replies to DMs (and
 * optionally mentions) with a random line, with a per-user cooldown and an
 * optional status change. Emits: 'status', 'reply', 'log'.
 */
class AfkDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this.cooldowns = new Map() // `${channelId}:${userId}` -> epoch ms
    this._msg = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    this._msg = (m) => this.onMessage(m)
    this.client.on('messageCreate', this._msg)
    this.applyStatus()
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
    this.cooldowns.clear()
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
    this.applyStatus()
  }

  applyStatus() {
    if (!this.isOnline() || !this.config) return
    const target = this.enabled ? this.config.afkStatus : this.config.returnStatus
    try {
      this.client.user.setStatus(target)
    } catch (err) {
      this.log('warn', `statut non changé : ${err && err.message ? err.message : err}`)
    }
  }

  pick() {
    const list = (this.config && this.config.responses) || []
    if (list.length === 0) return 'Je suis AFK.'
    return list[Math.floor(Math.random() * list.length)]
  }

  async webhookLog(author, content) {
    const c = this.config
    if (!c || !c.webhookEnabled || !c.webhookUrl) return
    try {
      await fetch(c.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [
            {
              title: 'DM reçu (AFK)',
              color: 0x00bfff,
              fields: [
                { name: 'De', value: String(author), inline: true },
                { name: 'Message', value: String(content).slice(0, 1800) || '*vide*', inline: false }
              ],
              timestamp: new Date().toISOString()
            }
          ]
        })
      })
    } catch (err) {
      this.log('warn', `webhook : ${err && err.message ? err.message : err}`)
    }
  }

  async onMessage(msg) {
    try {
      const c = this.config
      if (!this.enabled || !c || !this.isOnline()) return
      if (!msg || !msg.author) return
      if (msg.author.id === this.client.user.id) return
      if (msg.author.bot) return
      if (!msg.content) return

      const isDM = String(msg.channel && msg.channel.type).toUpperCase() === 'DM'
      if (c.dmOnly && !isDM) return
      if (!isDM) {
        const mentionsMe = msg.mentions && msg.mentions.has ? msg.mentions.has(this.client.user) : false
        if (!mentionsMe) return
        if (msg.mentions && msg.mentions.everyone) return
      }

      const key = `${msg.channel.id}:${msg.author.id}`
      const now = Date.now()
      const cd = Math.max(0, c.cooldownMinutes) * 60000
      const last = this.cooldowns.get(key)
      const authorName = msg.author.username || String(msg.author.id)
      if (last && now - last < cd) {
        this.emit('reply', { author: authorName, content: msg.content, replied: false, at: now })
        return
      }
      this.cooldowns.set(key, now)

      const body = this.pick() + (c.subtext ? `\n-# ${c.subtext}` : '')
      // small human-like delay
      await new Promise((r) => setTimeout(r, 1500 + Math.floor(Math.random() * 2500)))
      // Turned off or disconnected during the delay: send nothing.
      if (!this.enabled || !this.isOnline()) return
      let sent = null
      try {
        sent = await msg.channel.send(body)
      } catch (err) {
        this.log('warn', `réponse échouée : ${err && err.message ? err.message : err}`)
        return
      }

      void this.webhookLog(authorName, msg.content)
      this.emit('reply', { author: authorName, content: msg.content, replied: true, at: now })

      if (c.deleteAfterMinutes > 0 && sent) {
        setTimeout(
          () => {
            sent.delete().catch(() => {})
          },
          c.deleteAfterMinutes * 60000
        )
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
    this.cooldowns.clear()
    this.emit('status', { link: 'offline', tag: null, error: null })
  }
}

export default AfkDriver
