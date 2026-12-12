import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and watches a guild for new members:
 * greets them (channel message or DM) and, when a join flood is detected,
 * enters raid mode and can kick or ban incoming members.
 *
 * Emits: 'status' { link, tag, error }, 'stats' { guildName, raidActive,
 * recentJoins, greeted, actioned }, 'log' { level, text, at }.
 */
class GuardDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.joinTimes = [] // epoch ms of recent joins in the watched guild
    this.raidActive = false
    this.raidTimer = null
    this.guildName = null
    this.greeted = 0
    this.actioned = 0
    this._add = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    if (this.config && this.config.guildId) {
      const g = this.client.guilds.cache.get(String(this.config.guildId))
      this.guildName = g ? g.name : null
      if (!g) this.log('warn', 'le compte ne semble pas membre du serveur choisi')
    }
    this._add = (member) => {
      this.onMemberAdd(member).catch((err) => this.log('error', err && err.message ? err.message : String(err)))
    }
    this.client.on('guildMemberAdd', this._add)
    this.emitStats()
  }

  detach() {
    if (this.client && this._add) this.client.off('guildMemberAdd', this._add)
    this._add = null
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.attach()
  }

  dropClient() {
    this.detach()
    this.resetRaid()
    this.guildName = null
    this.client = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
    // Re-resolve the watched guild name for the UI.
    if (this.isOnline() && config && config.guildId) {
      const g = this.client.guilds.cache.get(String(config.guildId))
      this.guildName = g ? g.name : null
    } else if (!config || !config.guildId) {
      this.guildName = null
    }
    this.emitStats()
  }

  emitStats() {
    this.emit('stats', {
      guildName: this.guildName,
      raidActive: this.raidActive,
      recentJoins: this.joinTimes.length,
      greeted: this.greeted,
      actioned: this.actioned
    })
  }

  resetRaid() {
    this.raidActive = false
    this.joinTimes = []
    if (this.raidTimer) {
      clearTimeout(this.raidTimer)
      this.raidTimer = null
    }
    this.emitStats()
  }

  fillTemplate(tpl, member, guild) {
    const user = member.user
    return String(tpl || '')
      .replace(/\{user\}/g, `<@${user.id}>`)
      .replace(/\{username\}/g, user.username || 'membre')
      .replace(/\{server\}/g, guild ? guild.name : 'le serveur')
      .replace(/\{count\}/g, guild ? String(guild.memberCount) : '?')
  }

  async sendWelcome(member, guild) {
    const c = this.config
    if (!c) return
    const text = this.fillTemplate(c.welcomeMessage, member, guild)
    try {
      if (c.welcomeDm) {
        await member.send(text)
      } else {
        const ch = await this.client.channels.fetch(String(c.welcomeChannelId)).catch(() => null)
        if (!ch || typeof ch.send !== 'function') {
          this.log('warn', 'salon d’accueil introuvable ou non textuel')
          return
        }
        await ch.send(text)
      }
      this.greeted += 1
      this.log('love', `bienvenue envoyée à ${member.user.username} ♥`)
      this.emitStats()
    } catch (err) {
      this.log('warn', `accueil échoué : ${err && err.message ? err.message : err}`)
    }
  }

  async actOn(member, reason) {
    const c = this.config
    if (!c || c.raidAction === 'alert') return
    try {
      if (c.raidAction === 'ban') {
        await member.ban({ reason })
        this.log('warn', `banni : ${member.user.username} (${reason})`)
      } else {
        await member.kick(reason)
        this.log('warn', `expulsé : ${member.user.username} (${reason})`)
      }
      this.actioned += 1
      this.emitStats()
    } catch (err) {
      this.log('error', `action échouée sur ${member.user.username} : ${err && err.message ? err.message : err}`)
    }
  }

  async alert(text) {
    const c = this.config
    this.log('warn', text)
    if (!c || !c.alertChannelId) return
    try {
      const ch = await this.client.channels.fetch(String(c.alertChannelId)).catch(() => null)
      if (ch && typeof ch.send === 'function') await ch.send(`⚠️ ${text}`)
    } catch {
      /* noop */
    }
  }

  accountAgeDays(user) {
    // Discord snowflake epoch: 2015-01-01.
    const created = Number(BigInt(user.id) >> 22n) + 1420070400000
    return (Date.now() - created) / 86400000
  }

  async onMemberAdd(member) {
    const c = this.config
    if (!c || !c.guildId) return
    const guild = member.guild
    if (!guild || guild.id !== String(c.guildId)) return

    const now = Date.now()
    let suspicious = false
    let reason = ''

    // --- anti-raid detection ---
    if (c.raidEnabled) {
      const windowMs = Math.max(1, c.raidWindowSec) * 1000
      this.joinTimes = this.joinTimes.filter((t) => now - t < windowMs)
      this.joinTimes.push(now)

      const tooYoung =
        c.minAccountAgeDays > 0 && this.accountAgeDays(member.user) < c.minAccountAgeDays

      if (this.joinTimes.length >= Math.max(2, c.raidThreshold)) {
        if (!this.raidActive) {
          this.raidActive = true
          await this.alert(
            `Raid détecté : ${this.joinTimes.length} arrivées en ${c.raidWindowSec}s sur ${guild.name}.`
          )
        }
        suspicious = true
        reason = 'anti-raid: flux d’arrivées'
        // Auto-clear raid mode after a calm window.
        if (this.raidTimer) clearTimeout(this.raidTimer)
        this.raidTimer = setTimeout(() => this.resetRaid(), windowMs * 2)
      } else if (tooYoung) {
        suspicious = true
        reason = `anti-raid: compte de moins de ${c.minAccountAgeDays}j`
      }

      if (suspicious) {
        await this.actOn(member, reason)
        this.emitStats()
      }
    }

    // --- welcome (skip greeting members we just flagged/removed) ---
    if (c.welcomeEnabled && !suspicious) {
      await this.sendWelcome(member, guild)
    }
    this.emitStats()
  }

  async testWelcome() {
    const c = this.config
    if (!this.isOnline()) throw new Error('Connecte d’abord le compte')
    if (!c || !c.guildId) throw new Error('Choisis d’abord un serveur')
    const guild = this.client.guilds.cache.get(String(c.guildId))
    if (!guild) throw new Error('Serveur introuvable (le compte y est-il ?)')
    const me = await guild.members.fetch(this.client.user.id).catch(() => null)
    if (!me) throw new Error('Impossible de récupérer ton profil sur ce serveur')
    await this.sendWelcome(me, guild)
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
          () =>
            reject(
              new Error(
                lastDiag ? `timeout, ${lastDiag}` : 'Discord ne répond pas (timeout). Token expiré ou réseau bloqué ?'
              )
            ),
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
          const base =
            err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })

      const tag = client.user ? client.user.tag : null
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)

      this.attach()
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
    this.resetRaid()
    this.guildName = null
    this.emit('status', { link: 'offline', tag: null, error: null })
    this.emitStats()
  }
}

export default GuardDriver
