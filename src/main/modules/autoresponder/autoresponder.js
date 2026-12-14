import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and auto-replies to messages matching
 * user-defined rules. Emits: 'status', 'log', 'fired' ({rule, author, guild, at}),
 * 'tick' (rule/stat counters changed, so the UI can refresh).
 */
class AutoResponderDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this._msg = null

    this.lastGlobal = 0
    this.ruleCooldowns = new Map() // ruleId -> ts (ms)
    this.userCooldowns = new Map() // `${userId}:${ruleId}` -> ts (ms)
    this.loopHistory = [] // {at, key}
    this.seen = [] // recent message ids (dedupe)
  }

  attach() {
    this.detach()
    if (!this.client) return
    this._msg = (m) => this.onMessage(m)
    this.client.on('messageCreate', this._msg)
  }

  detach() {
    if (this.client && this._msg) this.client.off('messageCreate', this._msg)
    this._msg = null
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

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  // ── Template rendering ─────────────────────────────────────────────────────
  render(tmpl, message, rule) {
    const author = message.author
    const guild = message.guild
    const channel = message.channel
    let out = String(tmpl)
    out = out.replace(/\{user\}/g, author.mention || `@${author.username}`)
    out = out.replace(/\{username\}/g, author.username || 'User')
    out = out.replace(/\{display_name\}/g, author.displayName || author.globalName || author.username || 'User')
    out = out.replace(/\{user_id\}/g, String(author.id))
    out = out.replace(/\{server\}/g, guild ? guild.name : 'Direct Message')
    out = out.replace(/\{server_id\}/g, guild ? String(guild.id) : '0')
    out = out.replace(/\{channel\}/g, channel && channel.name ? `#${channel.name}` : 'DM')
    out = out.replace(/\{channel_id\}/g, String(channel.id))
    out = out.replace(/\{count\}/g, String((rule.triggersCount || 0) + 1))
    const now = new Date()
    out = out.replace(/\{time\}/g, now.toLocaleTimeString())
    out = out.replace(/\{date\}/g, now.toISOString().slice(0, 10))
    out = out.replace(/\{timestamp\}/g, `<t:${Math.floor(Date.now() / 1000)}:R>`)
    out = out.replace(/\{choose:([^}]+)\}/g, (_m, g1) => {
      const opts = String(g1)
        .split('|')
        .map((o) => o.trim())
        .filter(Boolean)
      return opts.length ? opts[Math.floor(Math.random() * opts.length)] : ''
    })
    out = out.replace(/\{random:(\d+)-(\d+)\}/g, (_m, a, b) => {
      const low = parseInt(a, 10)
      const high = parseInt(b, 10)
      if (Number.isNaN(low) || Number.isNaN(high) || high < low) return '0'
      return String(low + Math.floor(Math.random() * (high - low + 1)))
    })
    return out
  }

  matches(rule, content) {
    const triggers = Array.isArray(rule.triggers) ? rule.triggers : []
    if (!triggers.length) return false
    const cs = !!rule.caseSensitive
    const norm = cs ? content : content.toLowerCase()
    const type = rule.matchType || 'contains'

    if (type === 'regex') {
      for (const pat of triggers) {
        try {
          if (new RegExp(pat, cs ? '' : 'i').test(content)) return true
        } catch {
          /* bad pattern */
        }
      }
      return false
    }
    if (type === 'all_of') {
      for (const t of triggers) {
        const clean = cs ? t : t.toLowerCase()
        if (clean && !norm.includes(clean)) return false
      }
      return true
    }
    if (type === 'any_of') {
      for (const t of triggers) {
        const clean = cs ? t : t.toLowerCase()
        if (clean && norm.includes(clean)) return true
      }
      return false
    }
    for (const t of triggers) {
      const clean = cs ? t : t.toLowerCase()
      if (!clean) continue
      if (type === 'exact') {
        if (norm.trim() === clean.trim()) return true
      } else if (type === 'startswith') {
        if (norm.startsWith(clean)) return true
      } else if (type === 'endswith') {
        if (norm.endsWith(clean)) return true
      } else if (norm.includes(clean)) {
        return true
      }
    }
    return false
  }

  async typing(channel, text) {
    if (!this.config || !this.config.typingSimulation) return
    try {
      const delay = Math.min(4000, Math.max(800, (text.length / 25) * 1000)) * (0.9 + Math.random() * 0.3)
      if (channel.sendTyping) await channel.sendTyping()
      await new Promise((r) => setTimeout(r, delay))
    } catch {
      /* noop */
    }
  }

  async onMessage(message) {
    try {
      const c = this.config
      if (!this.enabled || !c || !this.isOnline()) return
      if (!message || !message.author) return
      if (message.author.id === this.client.user.id) return
      if (c.ignoreBots && message.author.bot) return
      if (message.webhookId) return

      const id = String(message.id)
      if (this.seen.includes(id)) return
      this.seen.push(id)
      if (this.seen.length > 200) this.seen.shift()

      const content = message.content || ''
      const isDm = !message.guild
      if (isDm && c.ignoreDms) return
      if (!content) return

      const now = Date.now()

      // Loop shield: max 3 fires / 6s per channel+user pair.
      const key = `${message.channel.id}:${message.author.id}`
      this.loopHistory.push({ at: now, key })
      if (this.loopHistory.length > 50) this.loopHistory.shift()
      const hits = this.loopHistory.filter((h) => now - h.at < 6000 && h.key === key).length
      if (hits > 3) return

      // Global cooldown.
      if (now - this.lastGlobal < (c.globalCooldown || 0) * 1000) return

      // Global server filter.
      const tg = String(c.targetGuildId || '').trim()
      if (tg && !['all', 'global', 'none', ''].includes(tg.toLowerCase())) {
        if (!message.guild || String(message.guild.id) !== tg) return
      }

      for (const rule of c.rules || []) {
        if (!rule.enabled) continue

        const rg = String(rule.guildId || '').trim()
        if (rg && !['all', 'global', 'none', ''].includes(rg.toLowerCase())) {
          if (!message.guild || String(message.guild.id) !== rg) continue
        }

        const scope = rule.scope || 'everywhere'
        if (scope === 'servers_only' && isDm) continue
        if (scope === 'dms_only' && !isDm) continue

        const mentionOnly = rule.mentionOnly || c.mentionOnlyDefault
        if (mentionOnly) {
          let mentioned = false
          try {
            if (message.mentions && message.mentions.has && message.mentions.has(this.client.user)) mentioned = true
          } catch {
            /* noop */
          }
          const ref = message.reference
          if (!mentioned && ref && ref.messageId) {
            try {
              const resolved = message.channel.messages.cache.get(ref.messageId)
              if (resolved && resolved.author && resolved.author.id === this.client.user.id) mentioned = true
            } catch {
              /* noop */
            }
          }
          if (!mentioned) continue
        }

        if (!this.matches(rule, content)) continue

        const ruleCd = (rule.ruleCooldown || 0) * 1000
        if (now - (this.ruleCooldowns.get(rule.id) || 0) < ruleCd) continue

        const userCd = (rule.userCooldown != null ? rule.userCooldown : c.defaultUserCooldown) * 1000
        const uKey = `${message.author.id}:${rule.id}`
        if (now - (this.userCooldowns.get(uKey) || 0) < userCd) continue

        const responses = Array.isArray(rule.responses) && rule.responses.length ? rule.responses : ['Hello!']
        const raw = responses[Math.floor(Math.random() * responses.length)]
        const text = this.render(raw, message, rule)

        this.lastGlobal = now
        this.ruleCooldowns.set(rule.id, now)
        this.userCooldowns.set(uKey, now)

        let sent = null
        const mode = rule.replyMode || 'reply'
        try {
          if (mode === 'dm') {
            const dm = message.author.dmChannel || (await message.author.createDM())
            await this.typing(dm, text)
            sent = await dm.send(text)
          } else if (mode === 'message') {
            await this.typing(message.channel, text)
            sent = await message.channel.send(text)
          } else {
            await this.typing(message.channel, text)
            try {
              sent = await message.reply({ content: text, allowedMentions: { repliedUser: !!rule.mentionAuthor } })
            } catch {
              sent = await message.channel.send(text)
            }
          }
        } catch (err) {
          this.log('warn', `envoi échoué : ${err && err.message ? err.message : err}`)
        }

        for (const em of rule.reactionEmojis || []) {
          const clean = String(em).trim()
          if (!clean) continue
          try {
            await message.react(clean)
            await new Promise((r) => setTimeout(r, 300))
          } catch {
            /* noop */
          }
        }

        const autodel = Number(rule.autoDeleteSeconds || 0)
        if (autodel > 0 && sent) {
          setTimeout(() => {
            try {
              sent.delete().catch(() => {})
            } catch {
              /* noop */
            }
          }, autodel * 1000)
        }

        rule.triggersCount = (rule.triggersCount || 0) + 1
        rule.lastTriggered = now
        this.emit('fired', {
          rule: rule.name || rule.id,
          author: message.author.username || String(message.author.id),
          guild: message.guild ? message.guild.name : 'DM',
          at: now,
          // Ids of the triggering message, so the page can link straight to it.
          guildId: message.guild ? String(message.guild.id) : null,
          channelId: String(message.channel.id),
          messageId: String(message.id)
        })
        this.emit('tick')
        break
      }
    } catch (err) {
      this.log('warn', `message : ${err && err.message ? err.message : err}`)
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

export default AutoResponderDriver
