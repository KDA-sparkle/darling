import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const KIND_COLOR = {
  join: 0x43b581,
  leave: 0xfaa61a,
  ban: 0x992d22,
  message: 0x5865f2,
  edit: 0xfaa61a,
  delete: 0xf04747,
  channel: 0x00b0f4,
  role: 0xeb459e
}

/** ids of a real Discord message, for a clickable link in the app (null in DMs for guildId). */
function msgRef(m) {
  if (!m || !m.id) return {}
  const channelId = m.channelId || (m.channel && m.channel.id) || null
  return { guildId: m.guild ? String(m.guild.id) : m.guildId ? String(m.guildId) : null, channelId: channelId ? String(channelId) : null, messageId: String(m.id) }
}

/**
 * Keeps ONE selfbot account connected and streams live events of a chosen server.
 * Emits 'status','log','guilds','activity'.
 */
class ServerActivityDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      serverId: '',
      webhookUrl: '',
      trackJoins: true,
      trackLeaves: true,
      trackBans: true,
      trackMessages: false,
      trackChannels: true,
      trackRoles: true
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
  }

  listGuilds() {
    if (!this.isOnline()) return []
    const out = []
    try {
      for (const g of this.client.guilds.cache.values()) out.push({ id: String(g.id), name: g.name })
    } catch {
      /* noop */
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    this.emit('guilds', out)
    return out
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

  inScope(guildId) {
    return guildId && String(guildId) === String(this.config.serverId)
  }

  async report(kind, actor, detail, message) {
    const info = {
      id: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind,
      actor: String(actor || '?'),
      detail: String(detail || '').slice(0, 300),
      at: Date.now(),
      ...msgRef(message)
    }
    this.emit('activity', info)
    this.log('ok', `${kind} · ${info.actor} · ${info.detail}`)
    const ts = Math.floor(Date.now() / 1000)
    const r = await this.postWebhook({
      username: 'Server Activity',
      embeds: [
        {
          title: kind,
          color: KIND_COLOR[kind] ?? 0x8b5cf6,
          description: `**${info.actor}** ${info.detail}`,
          fields: [{ name: 'Quand', value: `<t:${ts}:f>`, inline: true }]
        }
      ]
    })
    if (!r.ok && (this.config.webhookUrl || '').trim()) this.log('error', `webhook : ${r.error}`)
  }

  attach() {
    this.detach()
    const h = this._h
    const name = (u) => (u && (u.tag || u.username || u.name)) || (u && u.id) || '?'

    h.join = (member) => {
      try {
        if (!this.config.trackJoins || !this.inScope(member && member.guild && member.guild.id)) return
        this.report('join', name(member.user), 'a rejoint le serveur')
      } catch {
        /* noop */
      }
    }
    h.leave = (member) => {
      try {
        if (!this.config.trackLeaves || !this.inScope(member && member.guild && member.guild.id)) return
        this.report('leave', name(member.user), 'a quitté le serveur')
      } catch {
        /* noop */
      }
    }
    h.ban = (ban) => {
      try {
        if (!this.config.trackBans || !this.inScope(ban && ban.guild && ban.guild.id)) return
        this.report('ban', name(ban.user), 'a été banni')
      } catch {
        /* noop */
      }
    }
    h.msg = (m) => {
      try {
        if (!this.config.trackMessages || !m || !m.author || !this.inScope(m.guild && m.guild.id)) return
        this.report('message', name(m.author), `#${(m.channel && m.channel.name) || '?'} : ${m.content || '(pièce jointe)'}`, m)
      } catch {
        /* noop */
      }
    }
    h.edit = (oldM, newM) => {
      try {
        const m = newM || oldM
        if (!this.config.trackMessages || !m || !m.author || !this.inScope(m.guild && m.guild.id)) return
        this.report('edit', name(m.author), `a modifié dans #${(m.channel && m.channel.name) || '?'}`, m)
      } catch {
        /* noop */
      }
    }
    h.del = (m) => {
      try {
        if (!this.config.trackMessages || !m || !this.inScope(m.guild && m.guild.id)) return
        this.report('delete', name(m.author), `message supprimé dans #${(m.channel && m.channel.name) || '?'}`, m)
      } catch {
        /* noop */
      }
    }
    h.chCreate = (ch) => {
      try {
        if (!this.config.trackChannels || !this.inScope(ch && ch.guild && ch.guild.id)) return
        this.report('channel', ch.name || ch.id, 'salon créé')
      } catch {
        /* noop */
      }
    }
    h.chDelete = (ch) => {
      try {
        if (!this.config.trackChannels || !this.inScope(ch && ch.guild && ch.guild.id)) return
        this.report('channel', ch.name || ch.id, 'salon supprimé')
      } catch {
        /* noop */
      }
    }
    h.roleCreate = (role) => {
      try {
        if (!this.config.trackRoles || !this.inScope(role && role.guild && role.guild.id)) return
        this.report('role', role.name || role.id, 'rôle créé')
      } catch {
        /* noop */
      }
    }
    h.roleDelete = (role) => {
      try {
        if (!this.config.trackRoles || !this.inScope(role && role.guild && role.guild.id)) return
        this.report('role', role.name || role.id, 'rôle supprimé')
      } catch {
        /* noop */
      }
    }

    this.client.on('guildMemberAdd', h.join)
    this.client.on('guildMemberRemove', h.leave)
    this.client.on('guildBanAdd', h.ban)
    this.client.on('messageCreate', h.msg)
    this.client.on('messageUpdate', h.edit)
    this.client.on('messageDelete', h.del)
    this.client.on('channelCreate', h.chCreate)
    this.client.on('channelDelete', h.chDelete)
    this.client.on('roleCreate', h.roleCreate)
    this.client.on('roleDelete', h.roleDelete)
  }

  detach() {
    if (!this.client) return
    const h = this._h
    const off = (ev, fn) => fn && this.client.off(ev, fn)
    off('guildMemberAdd', h.join)
    off('guildMemberRemove', h.leave)
    off('guildBanAdd', h.ban)
    off('messageCreate', h.msg)
    off('messageUpdate', h.edit)
    off('messageDelete', h.del)
    off('channelCreate', h.chCreate)
    off('channelDelete', h.chDelete)
    off('roleCreate', h.roleCreate)
    off('roleDelete', h.roleDelete)
    this._h = {}
  }

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    return this.postWebhook({
      username: 'Server Activity',
      embeds: [{ title: 'Test Server Activity', description: 'Ceci est un test.', color: 0x8b5cf6 }]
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
      this.listGuilds()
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

export default ServerActivityDriver
