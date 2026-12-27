import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and watches for compromised-account raids:
 * the same user posting attachment-heavy messages across many channels fast
 * (fake MrBeast / Nitro QR scams). Can block / delete / kick / ban. Defensive.
 * Emits 'status', 'log', 'stats', 'incident'.
 */
class ScamDetectorDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = {
      enabled: true,
      minChannels: 3,
      windowSeconds: 15,
      minAttachments: 4,
      autoBlock: true,
      autoDelete: true,
      autoKick: false,
      autoBan: false
    }
    this.stats = { scanned: 0, caught: 0, deleted: 0, blocked: 0, kicked: 0, banned: 0 }
    this.window = new Map() // userId -> [{channelId, time, message}]
    this.cooldown = new Map() // `${userId}:${guildId}` -> ts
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

  emitStats() {
    this.emit('stats', { ...this.stats })
  }

  canDelete(message, me) {
    try {
      const ch = message.channel
      if (ch && typeof ch.permissionsFor === 'function' && me) {
        const p = ch.permissionsFor(me)
        return !!(p && (p.has('MANAGE_MESSAGES') || p.has('ADMINISTRATOR')))
      }
    } catch {
      /* noop */
    }
    return false
  }

  async handleRaid(userId, guildId, records, author, guild) {
    const client = this.client
    await new Promise((r) => setTimeout(r, 2500))
    // disconnected or switched account during the delay: drop the raid
    if (!client || this.client !== client) return
    const actions = []
    const me = guild ? guild.members && (guild.members.me || guild.members.cache.get(this.client.user.id)) : null

    if (this.config.autoBlock && author && typeof author.block === 'function') {
      try {
        await author.block()
        actions.push('bloqué')
        this.stats.blocked += 1
      } catch {
        /* noop */
      }
    }

    if (this.config.autoDelete) {
      let deleted = 0
      for (const rec of records) {
        const msg = rec.message
        if (msg && this.canDelete(msg, me)) {
          try {
            await msg.delete()
            deleted += 1
          } catch {
            /* noop */
          }
        }
      }
      if (deleted) {
        actions.push(`${deleted} msg supprimé(s)`)
        this.stats.deleted += deleted
      }
    }

    if (this.config.autoKick && guild && author && me) {
      try {
        const perms = me.permissions
        if (perms && (perms.has('KICK_MEMBERS') || perms.has('ADMINISTRATOR')) && typeof guild.members.kick === 'function') {
          await guild.members.kick(author, 'Raid de scam détecté (Scam Detector)')
          actions.push('kické')
          this.stats.kicked += 1
        }
      } catch {
        /* noop */
      }
    }

    if (this.config.autoBan && guild && author && me) {
      try {
        const perms = me.permissions
        if (perms && (perms.has('BAN_MEMBERS') || perms.has('ADMINISTRATOR')) && typeof guild.members.ban === 'function') {
          await guild.members.ban(author, { reason: 'Raid de scam détecté (Scam Detector)' })
          actions.push('banni')
          this.stats.banned += 1
        }
      } catch {
        /* noop */
      }
    }

    if (!actions.length) actions.push('détecté et journalisé')

    const channels = [...new Set(records.map((r) => r.channelName))]
    let avatarUrl = null
    try {
      avatarUrl = author && author.displayAvatarURL ? author.displayAvatarURL() : null
    } catch {
      /* noop */
    }

    this.stats.caught += 1
    const incident = {
      id: `inc_${Date.now()}_${userId}`,
      userId: String(userId),
      userName: (author && (author.tag || author.username)) || `User-${userId}`,
      avatarUrl,
      guildName: guild ? guild.name : 'Inconnu',
      channels,
      actions: actions.join(', '),
      at: Date.now()
    }
    this.emit('incident', incident)
    this.emitStats()
    this.log('warn', `raid : ${incident.userName} sur ${channels.length} salons (${incident.actions})`)
  }

  attach() {
    this.detach()
    const me = this.client.user ? this.client.user.id : null
    this._onCreate = (message) => {
      try {
        this.stats.scanned += 1
        if (this.stats.scanned % 25 === 0) this.emitStats()

        if (!this.config.enabled) return
        if (!message.author || message.author.id === me) return
        if (message.author.bot) return

        const attachments = message.attachments ? message.attachments.size : 0
        const embeds = Array.isArray(message.embeds) ? message.embeds.length : 0
        if (attachments + embeds < Number(this.config.minAttachments || 4)) return

        const guild = message.guild
        const guildId = guild ? guild.id : 'DM'
        const userId = message.author.id
        const now = Date.now()
        const windowMs = Number(this.config.windowSeconds || 15) * 1000
        const channelName = message.channel && message.channel.name ? message.channel.name : String(message.channel && message.channel.id)

        const hist = (this.window.get(userId) || []).filter((r) => now - r.time <= windowMs && r.guildId === guildId)
        hist.push({ channelId: message.channel.id, channelName, guildId, time: now, message })
        this.window.set(userId, hist)

        const distinct = [...new Set(hist.map((r) => r.channelId))]
        if (distinct.length < Number(this.config.minChannels || 3)) return

        const key = `${userId}:${guildId}`
        if (now - (this.cooldown.get(key) || 0) < 5000) return
        this.cooldown.set(key, now)

        void this.handleRaid(userId, guildId, [...hist], message.author, guild)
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
    this.window.clear()
    this.cooldown.clear()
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

export default ScamDetectorDriver
