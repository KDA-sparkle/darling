import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { makeFail, postWebhook } from '../../selfbot/loggerKit.js'

const CONNECT_TIMEOUT_MS = 75000

/** ids of a real Discord message, for a clickable link in the app (null in DMs for guildId). */
function msgRef(m) {
  if (!m || !m.id) return {}
  const channelId = m.channelId || (m.channel && m.channel.id) || null
  return { guildId: m.guild ? String(m.guild.id) : m.guildId ? String(m.guildId) : null, channelId: channelId ? String(channelId) : null, messageId: String(m.id) }
}

/**
 * Keeps ONE selfbot account connected and logs reactions (add / remove) either
 * everywhere or only in chosen channels. Emits 'status','log','reaction'.
 */
class ReactionLoggerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.fail = makeFail(this)
    this.config = { webhookUrl: '', mode: 'all', channels: [], logRemove: false, skipBots: true }
    this._add = null
    this._remove = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
    if (!Array.isArray(this.config.channels)) this.config.channels = []
  }

  postWebhook(payload) {
    return postWebhook(this.config.webhookUrl, payload)
  }

  inScope(channelId) {
    if (this.config.mode === 'all') return true
    return channelId && this.config.channels.includes(String(channelId))
  }

  async report(reaction, user, removed) {
    const msg = reaction && reaction.message
    const channel = msg && msg.channel
    const guild = msg && msg.guild
    const emoji = reaction && reaction.emoji ? reaction.emoji.name || reaction.emoji.id || '?' : '?'
    const info = {
      id: `${user && user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userName: (user && (user.tag || user.username)) || String(user && user.id),
      emoji: String(emoji),
      channelName: (channel && channel.name) || 'DM',
      guildName: (guild && guild.name) || 'DM',
      removed: !!removed,
      at: Date.now(),
      ...msgRef(msg)
    }
    this.emit('reaction', info)
    this.log('ok', `${info.userName} ${removed ? 'a retiré' : 'a ajouté'} ${info.emoji} dans #${info.channelName}`)
    const ts = Math.floor(Date.now() / 1000)
    const r = await this.postWebhook({
      username: 'Reaction Logger',
      embeds: [
        {
          title: removed ? 'Réaction retirée' : 'Réaction ajoutée',
          color: removed ? 0xf04747 : 0x43b581,
          description: `**${info.userName}** ${removed ? 'a retiré' : 'a ajouté'} ${info.emoji}`,
          fields: [
            { name: 'Salon', value: `#${info.channelName}`, inline: true },
            { name: 'Serveur', value: info.guildName, inline: true },
            { name: 'Quand', value: `<t:${ts}:f>`, inline: false }
          ]
        }
      ]
    })
    if (!r.ok && (this.config.webhookUrl || '').trim()) this.fail('webhook', r.error)
  }

  attach() {
    this.detach()
    this._add = async (reaction, user) => {
      try {
        if (user && this.client.user && user.id === this.client.user.id) return
        if (this.config.skipBots && user && user.bot) return
        const chId = reaction && reaction.message && reaction.message.channel && reaction.message.channel.id
        if (!this.inScope(chId)) return
        await this.report(reaction, user, false)
      } catch (err) {
        this.fail('réaction ajoutée', err)
      }
    }
    this._remove = async (reaction, user) => {
      try {
        if (!this.config.logRemove) return
        if (this.config.skipBots && user && user.bot) return
        const chId = reaction && reaction.message && reaction.message.channel && reaction.message.channel.id
        if (!this.inScope(chId)) return
        await this.report(reaction, user, true)
      } catch (err) {
        this.fail('réaction retirée', err)
      }
    }
    this.client.on('messageReactionAdd', this._add)
    this.client.on('messageReactionRemove', this._remove)
  }

  detach() {
    if (!this.client) return
    if (this._add) this.client.off('messageReactionAdd', this._add)
    if (this._remove) this.client.off('messageReactionRemove', this._remove)
    this._add = null
    this._remove = null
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

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    return this.postWebhook({
      username: 'Reaction Logger',
      embeds: [{ title: 'Test Reaction Logger', description: 'Ceci est un test.', color: 0x8b5cf6 }]
    })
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

export default ReactionLoggerDriver
