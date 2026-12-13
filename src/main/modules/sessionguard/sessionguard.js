import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const API = 'https://discord.com/api/v9'
const ALERT_COOLDOWN_MS = 300000

/**
 * Keeps ONE selfbot account connected and polls its active login sessions.
 * Untrusted sessions are alerted (dry-run) or logged out (enforce). Emits:
 * 'status', 'log', 'sessions', 'history', 'baseline', 'mfa'.
 */
class SessionGuardDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.enforce = false
    this.interval = 30
    this.trusted = new Set()
    this.timer = null
    this.polling = false
    this.lastAlerted = new Map() // hash -> ts
    this.pending = new Map() // hash -> {ticket, method, methods, desc}
    this.baselineDone = false
    this.consecutiveErrors = 0
  }

  useClient(client) {
    this.dropClient()
    this.client = client
    if (this.enabled) this.scheduleNext(1500)
  }

  dropClient() {
    this.stopLoop()
    this.client = null
  }

  isOnline() {
    return !!(this.client && this.client.user && this.client.token)
  }

  setGuard(enforce, interval, trusted) {
    this.enforce = !!enforce
    this.interval = Math.max(10, Number(interval) || 30)
    this.trusted = new Set(Array.isArray(trusted) ? trusted : [])
  }

  setEnabled(on) {
    this.enabled = !!on
    if (on) {
      if (this.isOnline()) this.scheduleNext(500)
    } else {
      this.stopLoop()
    }
  }

  stopLoop() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  scheduleNext(ms) {
    this.stopLoop()
    const delay = ms != null ? ms : this.interval * 1000 + Math.random() * 2000
    this.timer = setTimeout(() => this.poll(), delay)
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  async api(method, path, body, extraHeaders) {
    const headers = { authorization: this.client.token, 'content-type': 'application/json', ...(extraHeaders || {}) }
    const res = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
    let data = null
    const text = await res.text()
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
    return { status: res.status, data }
  }

  async getSessions() {
    const { status, data } = await this.api('GET', '/auth/sessions')
    if (status === 429) {
      throw new Error('rate-limited')
    }
    if (status === 401) throw new Error('401')
    if (data && Array.isArray(data.user_sessions)) return data.user_sessions
    if (Array.isArray(data)) return data
    return []
  }

  fmt(s) {
    const ci = (s && s.client_info) || {}
    return {
      hash: String(s.id_hash || ''),
      platform: ci.platform || '?',
      os: ci.os || '?',
      location: ci.location || '?',
      client: ci.client || '',
      lastUsed: String(s.approx_last_used_time || s.last_used || ''),
      current: s.id_hash === 'current'
    }
  }

  async logout(sid) {
    const { status, data } = await this.api('POST', '/auth/sessions/logout', { session_id_hashes: [sid] })
    if (status === 429) throw new Error('rate-limited')
    if (status === 401 && data && data.code === 60003) {
      const mfa = (data && data.mfa) || {}
      const err = new Error('mfa')
      err.mfa = true
      err.ticket = mfa.ticket || null
      err.methods = mfa.methods || []
      throw err
    }
    if (status >= 400) throw new Error(`HTTP ${status}`)
    return true
  }

  pickMethod(methods) {
    const types = (methods || []).map((m) => m && m.type).filter(Boolean)
    if (types.includes('totp')) return 'totp'
    if (types.includes('password')) return 'password'
    return types[0] || 'totp'
  }

  async emitSessions(raw) {
    const list = raw
      .filter((s) => s && typeof s === 'object')
      .map((s) => {
        const f = this.fmt(s)
        return { ...f, trusted: f.current || this.trusted.has(f.hash) }
      })
    this.emit('sessions', list)
  }

  async poll() {
    if (this.polling) return
    if (!this.enabled || !this.isOnline()) return
    this.polling = true
    try {
      const sessions = await this.getSessions()
      this.consecutiveErrors = 0
      void this.emitSessions(sessions)

      if (!this.baselineDone) {
        this.baselineDone = true
        const hashes = sessions
          .filter((s) => s && s.id_hash && s.id_hash !== 'current')
          .map((s) => String(s.id_hash))
        this.emit('baseline', hashes)
        this.log('info', `base de référence : ${hashes.length} session(s) existante(s) marquée(s) de confiance.`)
        // Trust them locally for this run too, so we don't kick on the same poll.
        for (const h of hashes) this.trusted.add(h)
      }

      for (const s of sessions) {
        if (!s || typeof s !== 'object') continue
        const sid = String(s.id_hash || '')
        if (!sid || sid === 'current' || this.trusted.has(sid)) continue
        const desc = this.describe(s)
        if (this.enforce) {
          try {
            await this.logout(sid)
            this.emit('history', { action: 'déconnectée', desc, hash: sid, at: Date.now() })
            this.log('alert', `session inconnue déconnectée : ${desc} (${sid.slice(0, 12)}...)`)
          } catch (err) {
            if (err && err.mfa) {
              const method = this.pickMethod(err.methods)
              this.pending.set(sid, { ticket: err.ticket, method, methods: err.methods, desc })
              this.emit('mfa', true)
              if (this.shouldAlert(sid)) {
                this.emit('history', { action: 'bloquée par 2FA', desc, hash: sid, at: Date.now() })
                this.log('alert', `session inconnue détectée mais déconnexion bloquée par la 2FA (${method}). Entre le code pour finir.`)
              }
            } else if (this.shouldAlert(sid)) {
              this.log('warn', `déconnexion échouée pour ${desc} : ${err && err.message ? err.message : err}`)
            }
          }
        } else if (this.shouldAlert(sid)) {
          this.emit('history', { action: 'détectée (dry-run)', desc, hash: sid, at: Date.now() })
          this.log('alert', `session inconnue détectée (dry-run, non déconnectée) : ${desc}`)
        }
      }
    } catch (err) {
      this.consecutiveErrors += 1
      const msg = err && err.message ? err.message : String(err)
      if (msg === 'rate-limited') {
        this.log('warn', 'limite de débit atteinte, nouvelle tentative plus tard.')
      } else {
        this.log('error', `erreur de scan (${this.consecutiveErrors}/5) : ${msg}`)
      }
      if (this.consecutiveErrors >= 5) {
        this.enabled = false
        this.emit('autoDisabled')
        this.log('error', 'Session Guard désactivé après 5 échecs consécutifs. Vérifie le compte puis relance.')
        this.consecutiveErrors = 0
        this.polling = false
        return
      }
    }
    this.polling = false
    if (this.enabled && this.isOnline()) this.scheduleNext()
  }

  describe(s) {
    const f = this.fmt(s)
    let base = `${f.platform} / ${f.os} / ${f.location}`
    if (f.client) base += ` (${f.client})`
    return base
  }

  shouldAlert(sid) {
    const last = this.lastAlerted.get(sid) || 0
    if (Date.now() - last < ALERT_COOLDOWN_MS) return false
    this.lastAlerted.set(sid, Date.now())
    return true
  }

  async listSessions() {
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    try {
      const sessions = await this.getSessions()
      void this.emitSessions(sessions)
    } catch (err) {
      this.log('error', `liste échouée : ${err && err.message ? err.message : err}`)
    }
  }

  async completeMfa(code) {
    if (!this.pending.size) {
      this.log('warn', 'aucune vérification 2FA en attente.')
      return false
    }
    // Most recent pending challenge.
    let sid = null
    let info = null
    for (const [k, v] of this.pending) {
      sid = k
      info = v
    }
    try {
      const fin = await this.api('POST', '/auth/mfa/finish', { ticket: info.ticket, mfa_type: info.method, data: String(code).trim() })
      const token = fin.data && fin.data.token
      if (!token) throw new Error('code refusé')
      await this.api('POST', '/auth/sessions/logout', { session_id_hashes: [sid] }, { 'X-Discord-MFA-Authorization': token })
      this.pending.delete(sid)
      this.emit('mfa', this.pending.size > 0)
      this.emit('history', { action: 'déconnectée (après 2FA)', desc: info.desc, hash: sid, at: Date.now() })
      this.log('done', `session déconnectée après 2FA : ${info.desc}`)
      return true
    } catch (err) {
      this.log('error', `2FA échouée : ${err && err.message ? err.message : err}`)
      return false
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

  disconnect() {
    this.stopLoop()
    this.baselineDone = false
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

export default SessionGuardDriver
