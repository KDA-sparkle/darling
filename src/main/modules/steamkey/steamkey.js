import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const REDEEM_URL = 'https://store.steampowered.com/account/ajaxregisterkey/'
const MAX_SEEN = 5000
const ERROR_PAUSE_AFTER = 4
const ERROR_PAUSE_MINUTES = 10

const GRP = '[A-Z0-9]{5}'
const STRICT_RE = new RegExp(
  `(?<![A-Z0-9])${GRP}(?:-${GRP}){2}(?:-${GRP}){2}(?![A-Z0-9])|(?<![A-Z0-9])${GRP}(?:-${GRP}){2}(?![A-Z0-9])`,
  'gi'
)
const ZERO_WIDTH_RE = /[​‌‍⁠﻿]/g
const MD_NOISE_RE = /[*`~|]/g

const RESULT_TEXT = {
  9: 'déjà possédé',
  13: 'non disponible dans ta région',
  14: 'clé invalide',
  15: 'déjà utilisée',
  24: 'nécessite un jeu de base non possédé',
  36: 'nécessite une autre plateforme',
  50: 'code portefeuille, pas une clé de jeu',
  53: 'LIMITE DE DÉBIT Steam'
}

/**
 * Keeps ONE selfbot account connected, watches for Steam keys and redeems them
 * with Steam cookies. Emits: 'status', 'log', 'stats', 'paused', 'cookiesExpired'.
 */
class SteamKeyDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this.cookies = { sessionid: '', steamLoginSecure: '' }
    this._msg = null
    this.seen = new Set()
    this.queue = []
    this.working = false
    this.pausedUntil = 0
    this.stats = { ok: 0, failed: 0, owned: 0, queued: 0 }
    this.failTimes = []
    this.consecErrors = 0
    this.msgFails = new Map()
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
    if (on) this.pump()
  }

  setCookies(sessionid, steamLoginSecure) {
    this.cookies = { sessionid: String(sessionid || '').trim(), steamLoginSecure: String(steamLoginSecure || '').trim() }
  }

  hasCookies() {
    return !!(this.cookies.sessionid && this.cookies.steamLoginSecure)
  }

  setSeen(list) {
    this.seen = new Set(Array.isArray(list) ? list : [])
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  pushStats() {
    this.emit('stats', { ...this.stats, queued: this.queue.length })
  }

  mask(key) {
    return `${key.slice(0, 5)}-*****-${key.slice(-5)}`
  }

  texts(message) {
    const out = [message.content || '']
    for (const emb of message.embeds || []) {
      if (emb.title) out.push(emb.title)
      if (emb.description) out.push(emb.description)
      for (const f of emb.fields || []) {
        if (f.name) out.push(f.name)
        if (f.value) out.push(f.value)
      }
      if (emb.footer && emb.footer.text) out.push(emb.footer.text)
    }
    return out
  }

  canonical(raw) {
    const flat = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    const parts = []
    for (let i = 0; i < flat.length; i += 5) parts.push(flat.slice(i, i + 5))
    return parts.join('-')
  }

  extractKeys(message) {
    const keys = []
    for (let text of this.texts(message)) {
      text = text.replace(ZERO_WIDTH_RE, '').replace(MD_NOISE_RE, '')
      for (const line of text.split(/\r?\n/)) {
        const matches = line.match(STRICT_RE) || []
        for (const raw of matches) {
          const k = this.canonical(raw)
          if (/[A-Z]/.test(k) && /\d/.test(k) && !keys.includes(k)) keys.push(k)
        }
      }
    }
    return keys
  }

  watching(message) {
    const c = this.config
    if (!c) return false
    const guild = message.guild
    if (!guild) return !!c.watchDms
    if (c.mode === 'all') return true
    const cid = String(message.channel.id)
    const gid = String(guild.id)
    return (Array.isArray(c.channelIds) && c.channelIds.includes(cid)) || (Array.isArray(c.guildIds) && c.guildIds.includes(gid))
  }

  async onMessage(message) {
    try {
      if (!this.enabled || !this.isOnline()) return
      if (!message || !message.author) return
      if (message.author.id === this.client.user.id) return
      if (!this.watching(message)) return
      const keys = this.extractKeys(message)
      for (const key of keys) {
        if (this.seen.has(key)) continue
        this.seen.add(key)
        if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value)
        this.emit('seen', [...this.seen].slice(-MAX_SEEN))
        const where = message.channel && message.channel.name ? `#${message.channel.name}` : 'MP'
        this.log('info', `clé trouvée ${this.mask(key)} dans ${where}`)
        this.queue.push({ key, mid: message.id ? String(message.id) : null })
        this.pushStats()
      }
      if (keys.length) this.pump()
    } catch (err) {
      this.log('warn', `message : ${err && err.message ? err.message : err}`)
    }
  }

  recentFailures() {
    const cutoff = Date.now() - 3600_000
    this.failTimes = this.failTimes.filter((t) => t >= cutoff)
    return this.failTimes.length
  }

  pause(reason, minutes) {
    const m = minutes != null ? minutes : Math.max(1, Number(this.config && this.config.cooldownMinutes) || 60)
    this.pausedUntil = Date.now() + m * 60_000
    this.emit('paused', this.pausedUntil)
    this.log('warn', `en pause ${m} min : ${reason}`)
  }

  async pump() {
    if (this.working) return
    this.working = true
    try {
      while (this.enabled && this.queue.length) {
        if (!this.isOnline()) break
        const now = Date.now()
        if (this.pausedUntil > now) break
        if (!this.hasCookies()) {
          this.log('warn', 'aucun cookie Steam configuré, redeem en pause.')
          break
        }
        if (this.recentFailures() >= Math.max(1, Number(this.config.maxFailuresPerHour) || 35)) {
          this.pause('trop d’échecs cette heure (protection anti-blocage Steam)')
          break
        }
        const job = this.queue.shift()
        this.pushStats()
        const limit = Number(this.config.maxFailsPerMessage) || 0
        if (job.mid && limit > 0 && (this.msgFails.get(job.mid) || 0) >= limit) {
          this.log('info', `ignoré ${this.mask(job.key)} (message déjà ${limit} clés en échec)`)
          this.seen.delete(job.key)
          continue
        }
        this.log('info', `redeem ${this.mask(job.key)} ...`)
        const r = await this.redeem(job.key)
        this.log(r.kind === 'success' ? 'success' : r.kind === 'owned' ? 'owned' : r.kind === 'error' ? 'error' : 'info', `${this.mask(job.key)} -> ${r.text}`)

        if (r.kind === 'success') {
          this.stats.ok += 1
          this.consecErrors = 0
        } else if (r.kind === 'owned') {
          this.stats.owned += 1
          this.consecErrors = 0
        } else if (r.kind === 'auth') {
          this.consecErrors = 0
          this.emit('cookiesExpired')
          this.log('error', 'cookies Steam expirés ou refusés. Mets-les à jour.')
          this.cookies = { sessionid: '', steamLoginSecure: '' }
          break
        } else if (r.kind === 'ratelimit') {
          this.consecErrors = 0
          this.failTimes.push(Date.now())
          this.pause('Steam a renvoyé une limite de débit')
          break
        } else if (r.kind === 'error') {
          this.consecErrors += 1
          this.failTimes.push(Date.now())
          if (this.consecErrors >= ERROR_PAUSE_AFTER) {
            this.consecErrors = 0
            this.pause(`${ERROR_PAUSE_AFTER} erreurs d’affilée`, ERROR_PAUSE_MINUTES)
            break
          }
        } else {
          // fail
          this.stats.failed += 1
          this.consecErrors = 0
          this.failTimes.push(Date.now())
          if (job.mid) this.msgFails.set(job.mid, (this.msgFails.get(job.mid) || 0) + 1)
        }
        this.pushStats()
        await new Promise((res) => setTimeout(res, Math.max(1, Number(this.config.delaySeconds) || 4) * 1000))
      }
    } finally {
      this.working = false
    }
  }

  async redeem(key) {
    try {
      const cookieHeader = `sessionid=${this.cookies.sessionid}; steamLoginSecure=${this.cookies.steamLoginSecure}`
      const body = new URLSearchParams({ product_key: key, sessionid: this.cookies.sessionid }).toString()
      const res = await fetch(REDEEM_URL, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          cookie: cookieHeader,
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: 'https://store.steampowered.com/account/registerkey',
          Origin: 'https://store.steampowered.com',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json, text/javascript, */*; q=0.01'
        },
        body,
        signal: AbortSignal.timeout(20_000)
      })
      if (res.status === 429) return { kind: 'ratelimit', text: 'HTTP 429' }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') || ''
        if (loc.toLowerCase().includes('login')) return { kind: 'auth', text: 'redirigé vers login, cookies refusés' }
        return { kind: 'error', text: `redirection HTTP ${res.status}` }
      }
      let data = null
      const text = await res.text()
      try {
        data = JSON.parse(text)
      } catch {
        return { kind: 'error', text: `réponse non-JSON (HTTP ${res.status})` }
      }
      if (data.success === 1) {
        let name = 'jeu inconnu'
        try {
          name = data.purchase_receipt_info.line_items[0].line_item_description || name
        } catch {
          /* noop */
        }
        return { kind: 'success', text: name }
      }
      if (data.success === 21) return { kind: 'auth', text: 'non connecté, cookies expirés' }
      const code = data.purchase_result_details
      const label = RESULT_TEXT[code] || `échec (code ${code})`
      if (code === 53) return { kind: 'ratelimit', text: label }
      if (code === 9) return { kind: 'owned', text: label }
      return { kind: 'fail', text: label, code }
    } catch (err) {
      return { kind: 'error', text: err && err.message ? err.message : String(err) }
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

export default SteamKeyDriver
