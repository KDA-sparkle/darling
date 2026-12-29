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
 * Keeps ONE selfbot account connected. Discord.js caches messages; when a cached
 * message that pinged you (or a DM) is deleted, it posts an alert to a webhook.
 * Emits 'status', 'log', 'count'.
 */
class GhostPingDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      webhookUrl: '',
      directMentions: true,
      roleMentions: true,
      everyoneMentions: false,
      deletedDms: true,
      mentionMe: true
    }
    this._onDelete = null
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
      return { ok: false, error: `Webhook refusé (HTTP ${res.status})` }
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) }
    }
  }

  /** Returns a short reason string if this deleted message is a ghost ping we want, else null. */
  reason(message) {
    const me = this.client.user ? this.client.user.id : null
    if (!message.author || message.author.id === me) return null

    if (!message.guild) {
      return this.config.deletedDms ? 'DM supprimé' : null
    }

    const mentions = message.mentions
    if (!mentions) return null

    if (this.config.everyoneMentions && mentions.everyone) return 'ping @everyone/@here'

    if (this.config.directMentions && mentions.users && me && mentions.users.has(me)) {
      return 'mention directe'
    }

    if (this.config.roleMentions && this.config.mentionMe && mentions.roles && mentions.roles.size) {
      try {
        const member = message.guild.members ? message.guild.members.cache.get(me) : null
        if (member && member.roles && member.roles.cache) {
          for (const roleId of mentions.roles.keys()) {
            if (member.roles.cache.has(roleId)) return 'mention de rôle'
          }
        }
      } catch {
        /* noop */
      }
    } else if (this.config.roleMentions && !this.config.mentionMe && mentions.roles && mentions.roles.size) {
      return 'mention de rôle'
    }

    return null
  }

  buildEmbed(reason, message) {
    const author = message.author
    const where = message.guild
      ? `${message.guild.name} · #${message.channel && message.channel.name ? message.channel.name : '?'}`
      : 'Messages privés'
    const ts = Math.floor(Date.now() / 1000)
    const embed = {
      title: `Ghost ping : ${reason}`,
      description: message.content && message.content.length ? message.content.slice(0, 2000) : '*Aucun contenu en cache*',
      color: 0xef4444,
      author: { name: author.tag || author.username || String(author.id) },
      fields: [
        { name: 'Où', value: where, inline: false },
        { name: 'Auteur', value: `${author.tag || author.username} (${author.id})`, inline: false },
        { name: 'Quand', value: `<t:${ts}:f>`, inline: false }
      ]
    }
    try {
      const av = author.displayAvatarURL ? author.displayAvatarURL() : null
      if (av) embed.author.icon_url = av
    } catch {
      /* noop */
    }
    return embed
  }

  async send(reason, message) {
    const r = await this.postWebhook({ username: 'Ghost Ping Logger', embeds: [this.buildEmbed(reason, message)] })
    if (r.ok) {
      this.emit('count')
      this.log('ok', `${reason} : ${message.author.tag || message.author.id}`, msgRef(message))
    } else {
      this.log('error', `webhook : ${r.error}`)
    }
    return r
  }

  async test() {
    const r = await this.postWebhook({
      username: 'Ghost Ping Logger',
      embeds: [
        {
          title: 'Test Ghost Ping Logger',
          description: 'Ceci est un test du Ghost Ping Logger.',
          color: 0x8b5cf6
        }
      ]
    })
    if (!r.ok) this.log('error', `webhook : ${r.error}`)
    else this.log('ok', 'test envoyé')
    return r
  }

  attach() {
    this.detach()
    this._onDelete = async (message) => {
      try {
        const reason = this.reason(message)
        if (!reason) return
        await this.send(reason, message)
      } catch {
        /* noop */
      }
    }
    this.client.on('messageDelete', this._onDelete)
  }

  detach() {
    if (!this.client) return
    if (this._onDelete) this.client.off('messageDelete', this._onDelete)
    this._onDelete = null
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

export default GhostPingDriver
