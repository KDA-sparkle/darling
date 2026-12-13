import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/** ids of a real Discord message, for a clickable link in the app (null in DMs for guildId). */
function msgRef(m) {
  if (!m || !m.id) return {}
  const channelId = m.channelId || (m.channel && m.channel.id) || null
  return { guildId: m.guild ? String(m.guild.id) : m.guildId ? String(m.guildId) : null, channelId: channelId ? String(channelId) : null, messageId: String(m.id) }
}

/**
 * Keeps ONE selfbot account connected and mirrors incoming DMs (plus deleted /
 * edited ones) to a Discord webhook. Emits 'status', 'log', 'count'.
 */
class DmLoggerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = { webhookUrl: '', logReceived: true, logDeleted: true, logEdited: true, logSelf: false }
    this._onCreate = null
    this._onDelete = null
    this._onUpdate = null
  }

  /** `ref` = optional message ids (see msgRef) so the app can link to the message. */
  log(level, text, ref) {
    this.emit('log', { level, text, at: Date.now(), ...(ref || {}) })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
  }

  isDm(message) {
    return !message.guild
  }

  async postWebhook(payload) {
    const url = (this.config.webhookUrl || '').trim()
    if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url)) {
      return { ok: false, error: 'Webhook invalide' }
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (res.status === 200 || res.status === 204) return { ok: true }
      return { ok: false, error: `HTTP ${res.status}` }
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) }
    }
  }

  buildEmbed(title, color, author, content, when) {
    const fields = [{ name: 'ID utilisateur', value: String(author.id), inline: true }]
    const ts = Math.floor((when || Date.now()) / 1000)
    fields.push({ name: 'Quand', value: `<t:${ts}:f> · <t:${ts}:R>`, inline: false })
    const embed = {
      title,
      description: content && content.length ? content.slice(0, 2000) : '*Aucun contenu*',
      color,
      author: { name: author.tag || author.username || String(author.id) },
      fields
    }
    try {
      const av = author.displayAvatarURL ? author.displayAvatarURL() : null
      if (av) embed.author.icon_url = av
    } catch {
      /* noop */
    }
    return embed
  }

  async send(title, color, author, content, when, username, message) {
    const r = await this.postWebhook({
      username: username || 'DM Logger',
      embeds: [this.buildEmbed(title, color, author, content, when)]
    })
    if (r.ok) {
      this.emit('count')
      this.log('ok', `${title} : ${author.tag || author.id}`, msgRef(message))
    } else {
      this.log('error', `webhook : ${r.error}`)
    }
    return r
  }

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    const me = this.client.user
    return this.send('Test DM Logger', 0x8b5cf6, me, 'Ceci est un test du DM Logger.', Date.now(), 'DM Logger')
  }

  attach() {
    this.detach()
    const me = this.client.user ? this.client.user.id : null
    this._onCreate = async (message) => {
      try {
        if (!this.isDm(message)) return
        if (!this.config.logReceived) return
        if (!this.config.logSelf && message.author && message.author.id === me) return
        await this.send('DM reçu', 0x5865f2, message.author, message.content || '', Date.parse(message.createdAt) || Date.now(), undefined, message)
      } catch {
        /* noop */
      }
    }
    this._onDelete = async (message) => {
      try {
        if (!this.isDm(message)) return
        if (!this.config.logDeleted) return
        if (!message.author) return
        if (!this.config.logSelf && message.author.id === me) return
        await this.send('DM supprimé', 0xef4444, message.author, message.content || '*Non mis en cache*', Date.now(), undefined, message)
      } catch {
        /* noop */
      }
    }
    this._onUpdate = async (before, after) => {
      try {
        if (!after || !this.isDm(after)) return
        if (!this.config.logEdited) return
        if (!after.author) return
        if (!this.config.logSelf && after.author.id === me) return
        if (before && before.content === after.content) return
        const txt = `**Avant** : ${(before && before.content) || '*vide*'}\n**Après** : ${after.content || '*vide*'}`
        await this.send('DM édité', 0xf59e0b, after.author, txt, Date.now(), undefined, after)
      } catch {
        /* noop */
      }
    }
    this.client.on('messageCreate', this._onCreate)
    this.client.on('messageDelete', this._onDelete)
    this.client.on('messageUpdate', this._onUpdate)
  }

  detach() {
    if (!this.client) return
    if (this._onCreate) this.client.off('messageCreate', this._onCreate)
    if (this._onDelete) this.client.off('messageDelete', this._onDelete)
    if (this._onUpdate) this.client.off('messageUpdate', this._onUpdate)
    this._onCreate = this._onDelete = this._onUpdate = null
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

export default DmLoggerDriver
