import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and checks whether a given user is in a
 * voice channel across the shared servers. Read-only. Emits 'status', 'log'.
 */
class CheckVcDriver extends EventEmitter {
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

  async check(userId) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    const id = String(userId).replace(/[<@!>]/g, '').trim()
    if (!/^\d{5,25}$/.test(id)) return { ok: false, error: 'ID utilisateur invalide' }
    try {
      let userTag = null
      try {
        const u = await this.client.users.fetch(id).catch(() => null)
        if (u) userTag = u.tag
      } catch {
        /* noop */
      }
      for (const guild of this.client.guilds.cache.values()) {
        const member = guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null))
        if (member && member.voice && member.voice.channel) {
          const ch = member.voice.channel
          this.log('ok', `${userTag || id} est dans ${ch.name} (${guild.name})`)
          return {
            ok: true,
            result: {
              userId: id,
              userTag,
              inVoice: true,
              guildName: guild.name,
              channelName: ch.name,
              channelId: ch.id,
              guildId: guild.id
            }
          }
        }
      }
      this.log('info', `${userTag || id} n’est dans aucun salon vocal`)
      return {
        ok: true,
        result: { userId: id, userTag, inVoice: false, guildName: null, channelName: null, channelId: null, guildId: null }
      }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.log('error', `vérification échouée : ${msg}`)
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

export default CheckVcDriver
