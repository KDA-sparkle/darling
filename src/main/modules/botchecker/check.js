import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

/**
 * Keeps ONE selfbot account connected and scans a guild for its bots.
 * Read-only. Emits 'status', 'log'.
 */
class BotCheckerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  listGuilds() {
    if (!this.isOnline()) return []
    return [...this.client.guilds.cache.values()].map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null
    }))
  }

  permNames(member) {
    const out = []
    try {
      const p = member.permissions
      if (!p) return out
      if (p.has('ADMINISTRATOR')) out.push('Administrateur')
      if (p.has('MANAGE_GUILD')) out.push('Gérer le serveur')
      if (p.has('MANAGE_CHANNELS')) out.push('Gérer les salons')
      if (p.has('MANAGE_ROLES')) out.push('Gérer les rôles')
      if (p.has('BAN_MEMBERS')) out.push('Bannir')
      if (p.has('KICK_MEMBERS')) out.push('Expulser')
      if (p.has('MANAGE_MESSAGES')) out.push('Gérer les messages')
      if (p.has('MENTION_EVERYONE')) out.push('Mentionner @everyone')
    } catch {
      /* noop */
    }
    return out
  }

  async scan(guildId) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    try {
      const guild =
        this.client.guilds.cache.get(String(guildId)) ||
        (await this.client.guilds.fetch(String(guildId)).catch(() => null))
      if (!guild) return { ok: false, error: 'Serveur introuvable' }

      // Try to pull the full member list; fall back to cache on failure.
      try {
        await Promise.race([
          guild.members.fetch(),
          new Promise((_r, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
        ])
      } catch {
        this.log('warn', 'liste complète des membres indisponible, scan du cache')
      }

      const members = [...guild.members.cache.values()].filter((m) => m.user && m.user.bot)
      const bots = members.map((m) => {
        const u = m.user
        const roles = m.roles && m.roles.cache ? [...m.roles.cache.values()].filter((r) => r.name !== '@everyone') : []
        const top = roles.length ? roles.sort((a, b) => b.position - a.position)[0] : null
        const isAdmin = !!(m.permissions && m.permissions.has && m.permissions.has('ADMINISTRATOR'))
        let status = 'Hors ligne'
        try {
          const s = m.presence && m.presence.status ? String(m.presence.status) : 'offline'
          status = s === 'online' ? 'En ligne' : s === 'idle' ? 'Inactif' : s === 'dnd' ? 'Ne pas déranger' : 'Hors ligne'
        } catch {
          /* noop */
        }
        return {
          id: u.id,
          name: m.displayName || u.username,
          tag: u.discriminator && u.discriminator !== '0' ? `${u.username}#${u.discriminator}` : `@${u.username}`,
          avatar: u.displayAvatarURL ? u.displayAvatarURL() : u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png` : DEFAULT_AVATAR,
          isAdmin,
          topRole: top ? top.name : 'Aucun',
          roles: roles.map((r) => r.name),
          permissions: this.permNames(m),
          status,
          joinedAt: m.joinedAt ? m.joinedAt.toISOString().slice(0, 10) : null,
          createdAt: u.createdAt ? u.createdAt.toISOString().slice(0, 10) : null
        }
      })
      bots.sort((a, b) => (a.isAdmin === b.isAdmin ? a.name.toLowerCase().localeCompare(b.name.toLowerCase()) : a.isAdmin ? -1 : 1))
      this.log('ok', `${bots.length} bot(s) trouvé(s) dans ${guild.name}`)
      return { ok: true, guild: { id: guild.id, name: guild.name }, bots }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.log('error', `scan échoué : ${msg}`)
      return { ok: false, error: msg }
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.client = client
  }

  dropClient() {
    this.client = null
  }

  disconnect() {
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

export default BotCheckerDriver
