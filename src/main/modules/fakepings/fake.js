import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and marks a channel as unread with a
 * chosen mention count, faking a notification badge. Emits 'status', 'log'.
 */
class FakePingsDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
  }

  log(level, text, ref) {
    this.emit('log', {
      level,
      text,
      at: Date.now(),
      guildId: ref && ref.guildId != null ? ref.guildId : null,
      channelId: ref && ref.channelId != null ? ref.channelId : null,
      messageId: ref && ref.messageId != null ? ref.messageId : null
    })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  async send(channelId, amount) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    const n = Math.max(1, Math.floor(Number(amount) || 0))
    try {
      const ch =
        this.client.channels.cache.get(String(channelId)) ||
        (await this.client.channels.fetch(String(channelId)).catch(() => null))
      if (!ch) return { ok: false, error: 'Salon introuvable' }

      let messageId = ch.lastMessageId
      if (!messageId && typeof ch.messages?.fetch === 'function') {
        const batch = await ch.messages.fetch({ limit: 1 }).catch(() => null)
        if (batch && batch.first && batch.first()) messageId = batch.first().id
      }
      if (!messageId) return { ok: false, error: 'Aucun message dans ce salon pour marquer' }

      await this.client.api.channels[ch.id].messages[messageId].ack.post({
        data: { manual: true, mention_count: n }
      })
      this.log('ok', `${n} fausse(s) mention(s) envoyée(s) sur ${ch.name || ch.id}`, {
        guildId: ch.guild ? String(ch.guild.id) : null,
        channelId: String(ch.id),
        messageId: String(messageId)
      })
      return { ok: true }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.log('warn', `échec : ${msg}`)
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

export default FakePingsDriver
