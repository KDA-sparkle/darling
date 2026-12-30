import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { classifyResponse, verdictText } from '../../auth/classify'

const CONNECT_TIMEOUT_MS = 75000
const API = 'https://discord.com/api/v9'
const CDN = 'https://cdn.discordapp.com'
const DISCORD_EPOCH = 1420070400000

/**
 * Keeps ONE selfbot account connected and looks up any user by ID over REST
 * (GET /users/{id}/profile) with the raw account token. Emits 'status', 'log',
 * 'result'.
 */
class UserSearchDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.token = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  intToHex(n) {
    if (n == null) return null
    const h = Number(n).toString(16).padStart(6, '0')
    return `#${h}`
  }

  snowflakeToDate(id) {
    try {
      const ms = Number((BigInt(id) >> 22n) + BigInt(DISCORD_EPOCH))
      return Number.isFinite(ms) ? ms : null
    } catch {
      return null
    }
  }

  avatarUrl(user) {
    if (!user) return null
    if (user.avatar) {
      const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png'
      return `${CDN}/avatars/${user.id}/${user.avatar}.${ext}?size=256`
    }
    return null
  }

  bannerUrl(user) {
    if (!user || !user.banner) return null
    const ext = String(user.banner).startsWith('a_') ? 'gif' : 'png'
    return `${CDN}/banners/${user.id}/${user.banner}.${ext}?size=600`
  }

  async search(userId) {
    if (!this.token) return { ok: false, error: 'Compte non connecté' }
    const id = String(userId).replace(/[<@!>]/g, '').trim()
    if (!/^\d{5,25}$/.test(id)) return { ok: false, error: 'ID invalide' }

    try {
      const res = await fetch(`${API}/users/${id}/profile?with_mutual_guilds=false`, {
        headers: { Authorization: this.token }
      })
      if (!res.ok) {
        if (res.status === 404) return { ok: false, error: 'Utilisateur introuvable' }
        const verdict = await classifyResponse(res)
        // Un 401 nu peut aussi venir d'un token mort depuis la connexion : ne rien affirmer.
        if (res.status === 401 && verdict.kind === 'RESTRICTED') return { ok: false, error: 'Accès refusé par Discord (HTTP 401). Si ça continue, reconnecte le compte.' }
        return { ok: false, error: verdictText(verdict) }
      }
      const data = await res.json()
      const user = data.user || {}
      const profile = data.user_profile || {}

      const badges = Array.isArray(data.badges)
        ? data.badges.map((b) => ({
            url: b.icon ? `${CDN}/badge-icons/${b.icon}.png` : '',
            description: b.description || ''
          }))
        : []

      const result = {
        userId: id,
        username: user.username
          ? user.discriminator && user.discriminator !== '0'
            ? `${user.username}#${user.discriminator}`
            : user.username
          : null,
        displayName: user.global_name || null,
        avatarUrl: this.avatarUrl(user),
        bannerUrl: this.bannerUrl(user),
        accentColor: this.intToHex(user.accent_color),
        themeColors:
          Array.isArray(profile.theme_colors) && profile.theme_colors.length
            ? profile.theme_colors.map((c) => this.intToHex(c)).filter(Boolean)
            : null,
        pronouns: profile.pronouns || null,
        bio: profile.bio || null,
        createdAt: this.snowflakeToDate(id),
        badges,
        bot: !!user.bot
      }
      this.emit('result', result)
      this.log('love', `profil trouvé : ${result.username || id} ♥`)
      return { ok: true }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.log('error', `recherche : ${msg}`)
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
      this.token = token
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
    this.token = client && client.token ? client.token : null
  }

  dropClient() {
    this.client = null
    this.token = null
  }

  disconnect() {
    this.token = null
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

export default UserSearchDriver
