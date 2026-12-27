import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const DELETE_DELAY_MS = 800
const MAX_LIMIT = 3000
const MAX_CHANNELS = 60
const MAX_FINDINGS = 300

// Ported from the original Privacy Sweep pattern set.
const PATTERNS = [
  ['email', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i, 'adresse e-mail'],
  ['phone', /(?<!\d)(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}(?!\d)/, 'numéro de téléphone'],
  [
    'address',
    /\b\d{1,6}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,5}\s+(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pkwy|parkway|rue|avenue|impasse|allee|allée)\b/i,
    'adresse postale'
  ],
  ['ip', /\b(?:\d{1,3}\.){3}\d{1,3}\b/, 'adresse IP'],
  ['discord_token', /\b[\w-]{24}\.[\w-]{6}\.[\w-]{25,110}\b/, 'texte en forme de token Discord'],
  ['api_key', /\b(?:sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|ghp_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{40,})\b/, 'texte en forme de clé API'],
  ['password', /\b(?:password|passwd|pwd|pass|mot de passe|token|api[_ -]?key|secret)\s*[:=]\s*\S{4,}/i, 'mot de passe / token'],
  ['payment', /\b(?:card number|credit card|debit card|routing number|bank account|cashapp|paypal|venmo|zelle|numero de carte|carte bancaire|iban|rib)\b/i, 'infos de paiement'],
  ['personal_id', /\b(?:student id|employee id|ssn|social security|home address|my address|locker combo|numero de securite|carte vitale)\b/i, 'identifiant personnel']
]

/**
 * Keeps ONE selfbot account connected. Scans YOUR OWN messages for sensitive
 * patterns, reports matches, and deletes on demand. Emits: 'status', 'log',
 * 'scanning', 'finding', 'stats', 'removed'.
 */
class PrivacySweepDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.scanning = false
    this.cancel = false
  }

  useClient(client) {
    this.dropClient()
    this.client = client
  }

  dropClient() {
    this.cancel = true
    this.client = null
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled() {}

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  redact(content) {
    let out = String(content || '').replace(/\s+/g, ' ').trim()
    for (const [, re] of PATTERNS) {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
      out = out.replace(g, (m) => (m.length <= 4 ? '••••' : `${m.slice(0, 2)}••••${m.slice(-2)}`))
    }
    return out.length > 140 ? `${out.slice(0, 140)}…` : out
  }

  matchKinds(content) {
    const kinds = []
    for (const [, re, label] of PATTERNS) {
      if (re.test(content)) kinds.push(label)
    }
    return kinds
  }

  channelName(channel) {
    if (!channel) return '?'
    if (channel.name) return channel.guild ? `${channel.guild.name} #${channel.name}` : `#${channel.name}`
    const recipient = channel.recipient || (channel.recipients && [...channel.recipients.values()][0])
    if (recipient) return `MP · ${recipient.username || recipient.tag || recipient.id}`
    return `salon ${channel.id}`
  }

  targetChannels() {
    const scope = (this.config && this.config.scope) || 'dms'
    const out = []
    const cache = this.client.channels.cache
    if (scope === 'channel') {
      const id = String((this.config && this.config.channelId) || '').trim()
      const ch = cache.get(id)
      if (ch && ch.messages && typeof ch.messages.fetch === 'function') out.push(ch)
      return out
    }
    const wantDm = scope === 'dms' || scope === 'all'
    const wantGuild = scope === 'servers' || scope === 'all'
    for (const ch of cache.values()) {
      if (out.length >= MAX_CHANNELS) break
      if (!ch || !ch.messages || typeof ch.messages.fetch !== 'function') continue
      const isDm = !ch.guild
      if (isDm && wantDm) out.push(ch)
      else if (!isDm && wantGuild && (ch.type === 'GUILD_TEXT' || ch.type === 0)) out.push(ch)
    }
    return out
  }

  async scan() {
    if (this.scanning) {
      this.log('warn', 'un scan est déjà en cours.')
      return
    }
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    const limit = Math.max(1, Math.min(MAX_LIMIT, Number(this.config && this.config.limit) || 300))
    const channels = this.targetChannels()
    if (!channels.length) {
      this.log('warn', 'aucun salon à scanner (ouvre-les une fois ou donne un identifiant).')
      return
    }

    this.scanning = true
    this.cancel = false
    this.emit('scanning', true)
    const selfId = this.client.user.id
    let scanned = 0
    let flagged = 0
    this.emit('stats', { scanned, flagged })
    this.log('info', `scan de ${channels.length} salon(s), ${limit} messages max par salon...`)

    try {
      for (const channel of channels) {
        if (this.cancel) break
        let before
        let fetchedHere = 0
        while (fetchedHere < limit && !this.cancel) {
          const take = Math.min(100, limit - fetchedHere)
          let batch
          try {
            batch = await channel.messages.fetch({ limit: take, ...(before ? { before } : {}) })
          } catch {
            break
          }
          if (!batch || batch.size === 0) break
          const arr = [...batch.values()]
          before = arr[arr.length - 1].id
          fetchedHere += arr.length
          for (const msg of arr) {
            if (!msg.author || msg.author.id !== selfId) continue
            scanned += 1
            const content = msg.content || ''
            if (!content) continue
            const kinds = this.matchKinds(content)
            if (kinds.length) {
              flagged += 1
              this.emit('finding', {
                channelId: String(channel.id),
                channelName: this.channelName(channel),
                messageId: String(msg.id),
                kinds,
                snippet: this.redact(content),
                at: msg.createdTimestamp || Date.now()
              })
              if (flagged >= MAX_FINDINGS) {
                this.log('warn', `limite de ${MAX_FINDINGS} résultats atteinte, scan arrêté.`)
                this.cancel = true
                break
              }
            }
          }
          this.emit('stats', { scanned, flagged })
        }
      }
    } catch (err) {
      this.log('error', `scan : ${err && err.message ? err.message : err}`)
    }

    this.scanning = false
    this.emit('scanning', false)
    this.emit('stats', { scanned, flagged })
    this.log('done', `scan terminé : ${flagged} message(s) signalé(s) sur ${scanned} analysé(s).`)
    this.cancel = false
  }

  stop() {
    if (this.scanning) {
      this.cancel = true
      this.log('info', 'arrêt du scan demandé...')
    }
  }

  async deleteOne(channelId, messageId) {
    if (!this.isOnline()) return { ok: false }
    try {
      const ch = this.client.channels.cache.get(channelId) || (await this.client.channels.fetch(channelId))
      const msg = await ch.messages.fetch(messageId)
      if (msg.author && msg.author.id === this.client.user.id) {
        await msg.delete()
        this.emit('removed', { channelId, messageId, ok: true })
        return { ok: true }
      }
    } catch (err) {
      this.log('warn', `suppression échouée : ${err && err.message ? err.message : err}`)
    }
    this.emit('removed', { channelId, messageId, ok: false })
    return { ok: false }
  }

  async deleteAll(findings) {
    if (!this.isOnline()) return
    this.log('info', `suppression de ${findings.length} message(s)...`)
    let done = 0
    let failed = 0
    const client = this.client
    for (const f of findings) {
      // disconnected or switched account: stop instead of failing one by one
      if (this.client !== client) break
      const r = await this.deleteOne(f.channelId, f.messageId)
      if (r.ok) done += 1
      else failed += 1
      await new Promise((r) => setTimeout(r, DELETE_DELAY_MS))
    }
    this.log('done', `supprimé : ${done}${failed ? `, échecs : ${failed}` : ''}.`)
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

  disconnect() {
    this.cancel = true
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.scanning = false
    this.emit('status', { link: 'offline', tag: null, error: null })
  }
}

export default PrivacySweepDriver
