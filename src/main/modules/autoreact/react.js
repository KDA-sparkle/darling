import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/** Normalize an emoji string to something message.react() accepts. */
function normalizeEmoji(raw) {
  const e = String(raw || '').trim()
  if (e.startsWith('<') && e.endsWith('>')) {
    let inner = e.slice(1, -1)
    if (inner.startsWith('a:')) inner = inner.slice(2)
    else if (inner.startsWith(':')) inner = inner.slice(1)
    return inner // name:id
  }
  return e
}

/** Compare a received reaction emoji against one of the configured emojis. */
function sameEmoji(reactionEmoji, configured) {
  const r = reactionEmoji
  const norm = normalizeEmoji(configured)
  // custom emoji id match
  if (r && r.id) return norm.endsWith(`:${r.id}`) || norm === `${r.name}:${r.id}`
  // unicode match
  return String(r && r.name ? r.name : r) === String(configured)
}

/**
 * Keeps ONE selfbot account connected and reacts automatically, either
 * mirroring a reaction or reacting to a target user's messages.
 * Emits 'status', 'log', 'reaction'.
 */
class AutoReactDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this._msg = null
    this._react = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  channelAllowed(channelId) {
    const ids = (this.config && this.config.channelIds) || []
    if (!ids.length) return true
    return ids.includes(String(channelId))
  }

  async reactWith(message, emojis) {
    const client = this.client
    const delay = Math.max(0, Number(this.config.delaySeconds) || 0)
    if (delay > 0) await new Promise((r) => setTimeout(r, delay * 1000))
    for (const raw of emojis) {
      // Detached or account switched while waiting: stop reacting.
      if (this.client !== client) return
      const emoji = normalizeEmoji(raw)
      if (!emoji) continue
      try {
        await message.react(emoji)
        this.emit('reaction')
        this.log('ok', `réaction ${raw} ajoutée`)
      } catch (err) {
        this.log('warn', `réaction ${raw} échouée : ${err && err.message ? err.message : String(err)}`)
      }
      await new Promise((r) => setTimeout(r, 500))
    }
  }

  attach() {
    this.detach()
    const client = this.client
    if (!client) return

    this._msg = async (message) => {
      try {
        const c = this.config
        if (!c || !c.enabled || c.mode !== 'target') return
        if (!message.author || message.author.id === client.user.id) return
        if (c.ignoreBots && message.author.bot) return
        if (!message.guild || String(message.guild.id) !== String(c.guildId)) return
        if (!c.targetUserId || String(message.author.id) !== String(c.targetUserId)) return
        if (!this.channelAllowed(message.channel.id)) return
        const emojis = (c.emojis || []).slice(0, 5)
        if (!emojis.length) return
        await this.reactWith(message, emojis)
      } catch {
        /* noop */
      }
    }

    this._react = async (reaction, user) => {
      try {
        const c = this.config
        if (!c || !c.enabled || c.mode !== 'mirror') return
        if (!user || user.id === client.user.id) return
        if (c.ignoreBots && user.bot) return
        const message = reaction.message
        if (!message || !message.guild || String(message.guild.id) !== String(c.guildId)) return
        if (!this.channelAllowed(message.channel.id)) return
        const emojis = (c.emojis || []).slice(0, 5)
        const match = emojis.find((e) => sameEmoji(reaction.emoji, e))
        if (!match) return
        await this.reactWith(message, [match])
      } catch {
        /* noop */
      }
    }

    client.on('messageCreate', this._msg)
    client.on('messageReactionAdd', this._react)
  }

  detach() {
    if (this.client) {
      if (this._msg) this.client.off('messageCreate', this._msg)
      if (this._react) this.client.off('messageReactionAdd', this._react)
    }
    this._msg = null
    this._react = null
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
      this.attach()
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

export default AutoReactDriver
