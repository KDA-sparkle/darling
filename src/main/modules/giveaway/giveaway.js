import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const GIVEAWAY_EMOJI = '🎉'

/**
 * Keeps ONE selfbot account connected and, while enabled, enters likely
 * giveaways by clicking the giveaway button (or reacting as a fallback) after a
 * randomized delay. Emits 'status', 'log', 'joined' ({entry}), 'skipped'.
 */
class GiveawayDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.enabled = false
    this.handled = new Set()
    this._msg = null
  }

  // `ref` = { guildId, channelId, messageId } when the line is about a message.
  log(level, text, ref) {
    this.emit('log', { level, text, at: Date.now(), ...(ref || {}) })
  }

  refOf(message) {
    return {
      guildId: message.guild ? String(message.guild.id) : null,
      channelId: String(message.channel ? message.channel.id : message.channelId || ''),
      messageId: String(message.id)
    }
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  rand(min, max) {
    const lo = Math.max(0, Number(min) || 0)
    const hi = Math.max(lo, Number(max) || lo)
    return lo + Math.random() * (hi - lo)
  }

  textOf(message) {
    const parts = [message.content || '']
    for (const e of message.embeds || []) {
      parts.push(e.title || '', e.description || '', e.author?.name || '', e.footer?.text || '')
      for (const f of e.fields || []) parts.push(f.name || '', f.value || '')
    }
    return parts.join(' \n ').toLowerCase()
  }

  firstButton(message) {
    for (const row of message.components || []) {
      for (const child of row.components || []) {
        const type = child.type
        const isButton = type === 'BUTTON' || type === 2
        if (isButton && child.customId && !child.disabled) return child.customId
      }
    }
    return null
  }

  scopeAllowed(message) {
    const c = this.config || {}
    const gid = message.guild ? String(message.guild.id) : ''
    const cid = String(message.channel ? message.channel.id : '')
    if (Array.isArray(c.guildIds) && c.guildIds.length && (!gid || !c.guildIds.includes(gid))) return false
    if (Array.isArray(c.channelIds) && c.channelIds.length && !c.channelIds.includes(cid)) return false
    return true
  }

  looksLikeGiveaway(message) {
    const c = this.config || {}
    if (c.botsOnly && !(message.author && message.author.bot)) return false
    const text = this.textOf(message)
    if (!text.trim()) return false
    const bl = (c.blacklist || []).map((x) => String(x).toLowerCase()).filter(Boolean)
    if (bl.some((w) => text.includes(w))) return false
    const kw = (c.keywords || []).map((x) => String(x).toLowerCase()).filter(Boolean)
    if (!kw.length) return false
    return kw.some((w) => text.includes(w))
  }

  guessPrize(message) {
    for (const e of message.embeds || []) {
      if (e.title) return String(e.title).slice(0, 120)
      if (e.description) return String(e.description).split('\n')[0].slice(0, 120)
    }
    if (message.content) return String(message.content).split('\n')[0].slice(0, 120)
    return 'giveaway'
  }

  attach() {
    this.detach()
    const client = this.client
    if (!client) return
    this._msg = (message) => {
      this.handle(message).catch(() => {})
    }
    client.on('messageCreate', this._msg)
  }

  detach() {
    if (this.client && this._msg) this.client.off('messageCreate', this._msg)
    this._msg = null
  }

  async handle(message) {
    if (!this.enabled || !this.isOnline()) return
    if (!message || !message.author) return
    if (message.author.id === this.client.user.id) return
    if (this.handled.has(message.id)) return
    if (!this.scopeAllowed(message)) return
    if (!this.looksLikeGiveaway(message)) return

    const c = this.config || {}
    const buttonId = this.firstButton(message)
    if (!buttonId && c.requireButton && !c.reactFallback) return
    if (!buttonId && !c.reactFallback) return

    this.handled.add(message.id)
    if (this.handled.size > 2000) {
      this.handled = new Set([...this.handled].slice(-1000))
    }

    const prize = this.guessPrize(message)
    const delay = this.rand(c.minDelay, c.maxDelay)
    const ref = this.refOf(message)
    this.log('info', `giveaway détecté : ${prize} (dans ${Math.round(delay)}s)`, ref)
    await new Promise((r) => setTimeout(r, delay * 1000))
    if (!this.enabled || !this.isOnline()) return

    const guildName = message.guild ? message.guild.name : null
    const channelId = String(message.channel ? message.channel.id : '')

    try {
      if (buttonId) {
        await message.clickButton(buttonId)
        this.emit('joined', { at: Date.now(), channelId, guildName, prize, method: 'button', guildId: ref.guildId, messageId: ref.messageId })
        this.log('ok', `entré (bouton) : ${prize}`, ref)
      } else if (c.reactFallback) {
        await message.react(GIVEAWAY_EMOJI)
        this.emit('joined', { at: Date.now(), channelId, guildName, prize, method: 'reaction', guildId: ref.guildId, messageId: ref.messageId })
        this.log('ok', `entré (réaction) : ${prize}`, ref)
      }
    } catch (err) {
      this.emit('skipped')
      this.log('warn', `échec d’entrée : ${err && err.message ? err.message : err}`, ref)
    }
  }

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

export default GiveawayDriver
