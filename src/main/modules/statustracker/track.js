import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const STATUS_COLOR = { online: 0x43b581, idle: 0xfaa61a, dnd: 0xf04747, offline: 0x747f8d }
const STATUS_FR = { online: 'En ligne', idle: 'Inactif', dnd: 'Ne pas déranger', offline: 'Hors ligne' }

/**
 * Keeps ONE selfbot account connected and logs presence changes of chosen users
 * (online/idle/dnd/offline), optionally to a webhook. Emits 'status','log','event'.
 */
class StatusTrackerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = { webhookUrl: '', targets: [], trackActivities: true, verbose: false }
    this.last = new Map() // userId -> status
    this.cooldown = new Map()
    this._onPresence = null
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

  buildEmbed(user, oldStatus, newStatus) {
    const ts = Math.floor(Date.now() / 1000)
    const embed = {
      title: `${user.tag || user.username || user.id} : ${STATUS_FR[newStatus] || newStatus}`,
      color: STATUS_COLOR[newStatus] ?? 0x747f8d,
      description: `${STATUS_FR[oldStatus] || oldStatus} → **${STATUS_FR[newStatus] || newStatus}**`,
      fields: [
        { name: 'ID', value: String(user.id), inline: true },
        { name: 'Quand', value: `<t:${ts}:f>`, inline: true }
      ]
    }
    try {
      const av = user.displayAvatarURL ? user.displayAvatarURL() : null
      if (av) embed.thumbnail = { url: av }
    } catch {
      /* noop */
    }
    return embed
  }

  async emitChange(user, oldStatus, newStatus) {
    let avatarUrl = null
    try {
      avatarUrl = user.displayAvatarURL ? user.displayAvatarURL() : null
    } catch {
      /* noop */
    }
    this.emit('event', {
      id: `${user.id}_${Date.now()}`,
      userId: String(user.id),
      userName: user.tag || user.username || String(user.id),
      avatarUrl,
      oldStatus,
      newStatus,
      at: Date.now()
    })
    this.log('ok', `${user.tag || user.id} : ${STATUS_FR[newStatus] || newStatus}`)
    const r = await this.postWebhook({ username: 'Status Tracker', embeds: [this.buildEmbed(user, oldStatus, newStatus)] })
    if (!r.ok && (this.config.webhookUrl || '').trim()) this.log('error', `webhook : ${r.error}`)
  }

  async test() {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    return this.postWebhook({
      username: 'Status Tracker',
      embeds: [{ title: 'Test Status Tracker', description: 'Ceci est un test.', color: 0x8b5cf6 }]
    })
  }

  attach() {
    this.detach()
    this._onPresence = (oldP, newP) => {
      try {
        const uid = newP && newP.userId ? String(newP.userId) : null
        if (!uid) return
        if (!this.config.targets.includes(uid)) {
          if (this.config.verbose) this.log('info', `présence ignorée : ${uid} hors de la liste suivie`)
          return
        }
        const newStatus = String(newP.status || 'offline').toLowerCase()
        const prev = this.last.get(uid)
        if (prev === newStatus) {
          if (this.config.verbose) this.log('info', `présence ignorée : ${uid} inchangée (${newStatus})`)
          return
        }
        const now = Date.now()
        if (now - (this.cooldown.get(uid) || 0) < 4000) {
          if (this.config.verbose) this.log('warn', `présence throttlée (<4s) : ${uid} ${prev || '?'} → ${newStatus}`)
          this.last.set(uid, newStatus)
          return
        }
        this.cooldown.set(uid, now)
        const oldStatus = prev || (oldP && oldP.status ? String(oldP.status).toLowerCase() : 'offline')
        this.last.set(uid, newStatus)
        const user = (newP.member && newP.member.user) || newP.user || (this.client.users && this.client.users.cache.get(uid)) || { id: uid }
        void this.emitChange(user, oldStatus, newStatus)
      } catch {
        /* noop */
      }
    }
    this.client.on('presenceUpdate', this._onPresence)
  }

  detach() {
    if (!this.client) return
    if (this._onPresence) this.client.off('presenceUpdate', this._onPresence)
    this._onPresence = null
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
    this.last.clear()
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

export default StatusTrackerDriver
