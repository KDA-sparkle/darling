import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const KIND_COLOR = { message: 0x5865f2, edit: 0xfaa61a, delete: 0xf04747, reaction: 0xeb459e, voice: 0x43b581 }

/** ids of a real Discord message, for a clickable link in the app (null in DMs for guildId). */
function msgRef(m) {
  if (!m || !m.id) return {}
  const channelId = m.channelId || (m.channel && m.channel.id) || null
  return { guildId: m.guild ? String(m.guild.id) : m.guildId ? String(m.guildId) : null, channelId: channelId ? String(channelId) : null, messageId: String(m.id) }
}

/**
 * Keeps ONE selfbot account connected and logs activity of chosen users across
 * shared servers. Emits 'status','log','activity'.
 */
class UserActivityDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      webhookUrl: '',
      targets: [],
      excludeServers: [],
      trackMessages: true,
      trackEdits: true,
      trackDeletes: true,
      trackReactions: false,
      trackVoice: true
    }
    this._h = {}
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
    if (!Array.isArray(this.config.targets)) this.config.targets = []
    if (!Array.isArray(this.config.excludeServers)) this.config.excludeServers = []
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

  isTarget(userId) {
    return userId && this.config.targets.includes(String(userId))
  }

  guildExcluded(guildId) {
    return guildId && this.config.excludeServers.includes(String(guildId))
  }

  async report(kind, user, detail, guild, message) {
    const info = {
      id: `${user && user.id ? user.id : '?'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: String(user && user.id ? user.id : '?'),
      userName: (user && (user.tag || user.username)) || String(user && user.id),
      kind,
      detail: String(detail || '').slice(0, 300),
      guildName: (guild && guild.name) || 'DM',
      at: Date.now(),
      ...msgRef(message)
    }
    this.emit('activity', info)
    this.log('ok', `${info.userName} · ${kind} · ${info.guildName}`)
    const ts = Math.floor(Date.now() / 1000)
    const r = await this.postWebhook({
      username: 'User Activity',
      embeds: [
        {
          title: `${info.userName} : ${kind}`,
          color: KIND_COLOR[kind] ?? 0x8b5cf6,
          description: info.detail || '(vide)',
          fields: [
            { name: 'Serveur', value: info.guildName, inline: true },
            { name: 'Quand', value: `<t:${ts}:f>`, inline: true }
          ]
        }
      ]
    })
    if (!r.ok && (this.config.webhookUrl || '').trim()) this.log('error', `webhook : ${r.error}`)
  }

  attach() {
    this.detach()
    const h = this._h

    h.msg = (m) => {
      try {
        if (!m || !m.author || !this.isTarget(m.author.id)) return
        if (this.guildExcluded(m.guild && m.guild.id)) return
        if (!this.config.trackMessages) return
        this.report('message', m.author, m.content || '(pièce jointe)', m.guild, m)
      } catch {
        /* noop */
      }
    }
    h.edit = (oldM, newM) => {
      try {
        const m = newM || oldM
        if (!m || !m.author || !this.isTarget(m.author.id)) return
        if (this.guildExcluded(m.guild && m.guild.id)) return
        if (!this.config.trackEdits) return
        this.report('edit', m.author, `${(oldM && oldM.content) || ''} → ${(newM && newM.content) || ''}`, m.guild, m)
      } catch {
        /* noop */
      }
    }
    h.del = (m) => {
      try {
        if (!m || !m.author || !this.isTarget(m.author.id)) return
        if (this.guildExcluded(m.guild && m.guild.id)) return
        if (!this.config.trackDeletes) return
        this.report('delete', m.author, m.content || '(vide)', m.guild, m)
      } catch {
        /* noop */
      }
    }
    h.react = (reaction, user) => {
      try {
        if (!this.isTarget(user && user.id)) return
        const g = reaction && reaction.message && reaction.message.guild
        if (this.guildExcluded(g && g.id)) return
        if (!this.config.trackReactions) return
        const emoji = reaction && reaction.emoji ? reaction.emoji.name || reaction.emoji.id : '?'
        this.report('reaction', user, `réaction ${emoji}`, g, reaction && reaction.message)
      } catch {
        /* noop */
      }
    }
    h.voice = (oldS, newS) => {
      try {
        const member = (newS && newS.member) || (oldS && oldS.member)
        const user = member && member.user
        if (!this.isTarget(user && user.id)) return
        const g = (newS && newS.guild) || (oldS && oldS.guild)
        if (this.guildExcluded(g && g.id)) return
        if (!this.config.trackVoice) return
        const oldCh = oldS && oldS.channel ? oldS.channel.name : null
        const newCh = newS && newS.channel ? newS.channel.name : null
        let detail
        if (!oldCh && newCh) detail = `a rejoint ${newCh}`
        else if (oldCh && !newCh) detail = `a quitté ${oldCh}`
        else if (oldCh && newCh && oldCh !== newCh) detail = `${oldCh} → ${newCh}`
        else return
        this.report('voice', user, detail, g)
      } catch {
        /* noop */
      }
    }

    this.client.on('messageCreate', h.msg)
    this.client.on('messageUpdate', h.edit)
    this.client.on('messageDelete', h.del)
    this.client.on('messageReactionAdd', h.react)
    this.client.on('voiceStateUpdate', h.voice)
  }

  detach() {
    if (!this.client) return
    const h = this._h
    if (h.msg) this.client.off('messageCreate', h.msg)
    if (h.edit) this.client.off('messageUpdate', h.edit)
    if (h.del) this.client.off('messageDelete', h.del)
    if (h.react) this.client.off('messageReactionAdd', h.react)
    if (h.voice) this.client.off('voiceStateUpdate', h.voice)
    this._h = {}
  }

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    return this.postWebhook({
      username: 'User Activity',
      embeds: [{ title: 'Test User Activity', description: 'Ceci est un test.', color: 0x8b5cf6 }]
    })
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

export default UserActivityDriver
