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
 * Keeps ONE selfbot account connected and mirrors deleted / edited / bulk-deleted
 * messages from monitored servers (and optionally DMs) to a webhook.
 * Emits 'status','log','count'.
 */
class MsgLoggerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = { webhookUrl: '', logDeleted: true, logEdited: true, logBulk: true, includeDms: false, skipBots: true, verbose: false }
    this.serverIds = []
    this._onDelete = null
    this._onUpdate = null
    this._onBulk = null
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

  setServers(ids) {
    this.serverIds = Array.isArray(ids) ? ids.map(String) : []
  }

  resolveGuild(id) {
    if (!this.client || !this.client.guilds) return null
    const g = this.client.guilds.cache.get(String(id))
    return g ? { id: g.id, name: g.name } : null
  }

  watched(message) {
    if (!message.guild) return this.config.includeDms
    return this.serverIds.includes(String(message.guild.id))
  }

  /** Bot-authored messages are the main log-spam source; skip them when asked. */
  isBot(message) {
    return !!(this.config.skipBots && message && message.author && message.author.bot)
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

  where(message) {
    if (message.guild) {
      const ch = message.channel && message.channel.name ? `#${message.channel.name}` : '?'
      return `${message.guild.name} · ${ch}`
    }
    return 'Messages privés'
  }

  attachments(message) {
    if (!message.attachments || !message.attachments.size) return null
    return [...message.attachments.values()].map((a) => a.name || a.url).join(', ')
  }

  async send(title, color, message, content) {
    const author = message.author
    const ts = Math.floor(Date.now() / 1000)
    const fields = [
      { name: 'Où', value: this.where(message), inline: false },
      { name: 'Auteur', value: author ? `${author.tag || author.username} (${author.id})` : 'inconnu', inline: false },
      { name: 'Quand', value: `<t:${ts}:f>`, inline: true }
    ]
    const att = this.attachments(message)
    if (att) fields.push({ name: 'Pièces jointes', value: att.slice(0, 1000), inline: false })
    const embed = {
      title,
      description: content && content.length ? content.slice(0, 2000) : '*Aucun contenu en cache*',
      color,
      fields
    }
    if (author) {
      embed.author = { name: author.tag || author.username || String(author.id) }
      try {
        const av = author.displayAvatarURL ? author.displayAvatarURL() : null
        if (av) embed.author.icon_url = av
      } catch {
        /* noop */
      }
    }
    const r = await this.postWebhook({ username: 'Server Message Logger', embeds: [embed] })
    if (r.ok) {
      this.emit('count')
      this.log('ok', `${title} : ${(author && (author.tag || author.id)) || '?'}`, msgRef(message))
    } else {
      this.log('error', `webhook : ${r.error}`)
    }
  }

  attach() {
    this.detach()
    const me = this.client.user ? this.client.user.id : null
    this._onDelete = async (message) => {
      try {
        if (!this.config.logDeleted) return
        if (!this.watched(message)) {
          if (this.config.verbose) this.log('info', `suppr. ignorée : ${this.where(message)} hors surveillance`)
          return
        }
        if (message.author && message.author.id === me) {
          if (this.config.verbose) this.log('info', 'suppr. ignorée : ton propre message')
          return
        }
        if (this.isBot(message)) {
          if (this.config.verbose) this.log('info', `suppr. ignorée : auteur bot (${(message.author && (message.author.tag || message.author.id)) || '?'})`)
          return
        }
        await this.send('Message supprimé', 0xef4444, message, message.content || '')
      } catch {
        /* noop */
      }
    }
    this._onUpdate = async (before, after) => {
      try {
        if (!after || !this.config.logEdited) return
        if (!this.watched(after)) {
          if (this.config.verbose) this.log('info', `édition ignorée : ${this.where(after)} hors surveillance`)
          return
        }
        if (after.author && after.author.id === me) {
          if (this.config.verbose) this.log('info', 'édition ignorée : ton propre message')
          return
        }
        if (this.isBot(after)) {
          if (this.config.verbose) this.log('info', `édition ignorée : auteur bot (${(after.author && (after.author.tag || after.author.id)) || '?'})`)
          return
        }
        if (before && before.content === after.content) {
          if (this.config.verbose) this.log('info', 'édition ignorée : contenu inchangé (embed/aperçu)')
          return
        }
        const txt = `**Avant** : ${(before && before.content) || '*vide*'}\n**Après** : ${after.content || '*vide*'}`
        await this.send('Message édité', 0xf59e0b, after, txt)
      } catch {
        /* noop */
      }
    }
    this._onBulk = async (messages) => {
      try {
        if (!this.config.logBulk) return
        const all = [...messages.values()]
        if (!all.length || !this.watched(all[0])) return
        const list = all.filter((m) => !this.isBot(m))
        if (!list.length) return
        const lines = list
          .slice(0, 30)
          .map((m) => `**${m.author ? m.author.tag || m.author.username : '?'}** : ${m.content || '*vide*'}`)
          .join('\n')
          .slice(0, 3800)
        await this.postWebhook({
          username: 'Server Message Logger',
          content: `🗑️ **${list.length} messages supprimés** · ${this.where(list[0])}\n\n${lines}`
        })
        this.emit('count')
        this.log('ok', `bulk : ${list.length} messages`)
      } catch {
        /* noop */
      }
    }
    this.client.on('messageDelete', this._onDelete)
    this.client.on('messageUpdate', this._onUpdate)
    this.client.on('messageDeleteBulk', this._onBulk)
  }

  detach() {
    if (!this.client) return
    if (this._onDelete) this.client.off('messageDelete', this._onDelete)
    if (this._onUpdate) this.client.off('messageUpdate', this._onUpdate)
    if (this._onBulk) this.client.off('messageDeleteBulk', this._onBulk)
    this._onDelete = this._onUpdate = this._onBulk = null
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

export default MsgLoggerDriver
