import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const ACTION_COLOR = { log: 0x8b5cf6, delete: 0xfaa61a, timeout: 0xf04747, kick: 0xf04747, ban: 0x992d22 }

/**
 * Keeps ONE selfbot account connected and watches "bait" channels. When a
 * non-whitelisted member posts in one, runs the configured action and reports
 * the incident. Emits 'status','log','incident'.
 */
class HoneypotDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      webhookUrl: '',
      channels: [],
      action: 'log',
      timeoutMinutes: 60,
      whitelistUsers: [],
      whitelistRoles: [],
      ignoreAdmins: true
    }
    this._onMessage = null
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
    if (!Array.isArray(this.config.whitelistUsers)) this.config.whitelistUsers = []
    if (!Array.isArray(this.config.whitelistRoles)) this.config.whitelistRoles = []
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

  buildEmbed(info, ok) {
    const ts = Math.floor(Date.now() / 1000)
    return {
      title: `Honeypot : ${info.action}`,
      color: ACTION_COLOR[info.action] ?? 0x8b5cf6,
      description: ok ? `Action **${info.action}** appliquée.` : `Action **${info.action}** échouée.`,
      fields: [
        { name: 'Membre', value: `${info.userName} (${info.userId})`, inline: false },
        { name: 'Salon', value: `#${info.channelName}`, inline: true },
        { name: 'Serveur', value: info.guildName || '?', inline: true },
        { name: 'Message', value: (info.content || '(vide)').slice(0, 900), inline: false },
        { name: 'Quand', value: `<t:${ts}:f>`, inline: false }
      ]
    }
  }

  isWhitelisted(member, authorId) {
    if (this.config.whitelistUsers.includes(String(authorId))) return true
    if (member && this.config.ignoreAdmins) {
      try {
        if (member.permissions && (member.permissions.has('Administrator') || member.permissions.has('ManageGuild'))) return true
      } catch {
        /* older perms API */
      }
    }
    if (member && member.roles && member.roles.cache) {
      for (const rid of this.config.whitelistRoles) {
        if (member.roles.cache.has(rid)) return true
      }
    }
    return false
  }

  async runAction(message) {
    const action = this.config.action
    if (action === 'log') return true
    try {
      if (action === 'delete') {
        await message.delete()
        return true
      }
      const member = message.member
      if (action === 'timeout') {
        if (!member) return false
        const ms = Math.max(1, Math.min(40320, Number(this.config.timeoutMinutes) || 60)) * 60000
        await member.timeout(ms, 'Honeypot: bait channel')
        return true
      }
      if (action === 'kick') {
        if (!member) return false
        await member.kick('Honeypot: bait channel')
        return true
      }
      if (action === 'ban') {
        if (!member) return false
        await member.ban({ reason: 'Honeypot: bait channel' })
        return true
      }
    } catch (err) {
      this.log('error', `action ${action} : ${err && err.message ? err.message : String(err)}`)
      return false
    }
    return false
  }

  attach() {
    this.detach()
    this._onMessage = async (message) => {
      try {
        if (!message || !message.guild || !message.author) return
        if (message.author.id === (this.client.user && this.client.user.id)) return
        const chId = String(message.channel && message.channel.id)
        if (!this.config.channels.includes(chId)) return
        if (this.isWhitelisted(message.member, message.author.id)) return

        const info = {
          id: `${message.author.id}_${Date.now()}`,
          userId: String(message.author.id),
          userName: message.author.tag || message.author.username || String(message.author.id),
          channelId: chId,
          channelName: (message.channel && message.channel.name) || chId,
          guildName: (message.guild && message.guild.name) || '',
          guildId: String(message.guild.id),
          messageId: String(message.id),
          content: String(message.content || ''),
          action: this.config.action,
          at: Date.now()
        }
        const ok = await this.runAction(message)
        this.emit('incident', { ...info, ok })
        this.log(ok ? 'warn' : 'error', `${info.userName} dans #${info.channelName} → ${info.action}${ok ? '' : ' (échec)'}`)
        const r = await this.postWebhook({ username: 'Honeypot', embeds: [this.buildEmbed(info, ok)] })
        if (!r.ok && (this.config.webhookUrl || '').trim()) this.log('error', `webhook : ${r.error}`)
      } catch {
        /* noop */
      }
    }
    this.client.on('messageCreate', this._onMessage)
  }

  detach() {
    if (!this.client) return
    if (this._onMessage) this.client.off('messageCreate', this._onMessage)
    this._onMessage = null
  }

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    return this.postWebhook({
      username: 'Honeypot',
      embeds: [{ title: 'Test Honeypot', description: 'Ceci est un test.', color: 0x8b5cf6 }]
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

export default HoneypotDriver
