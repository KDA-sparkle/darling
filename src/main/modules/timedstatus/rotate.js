import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const TICK_MS = 30000

function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''))
  if (!m) return null
  const h = Number(m[1])
  const mm = Number(m[2])
  if (h > 23 || mm > 59) return null
  return h * 60 + mm
}

// A rule matches now if start <= now < end, with wrap-around past midnight.
function ruleMatches(rule, nowMin) {
  const s = toMinutes(rule.start)
  const e = toMinutes(rule.end)
  if (s == null || e == null) return false
  if (s === e) return true
  if (s < e) return nowMin >= s && nowMin < e
  return nowMin >= s || nowMin < e
}

/**
 * Keeps ONE selfbot account connected and rotates its presence by time of day.
 * Emits 'status','log','applied'.
 */
class TimedStatusDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = { enabled: true, fallback: 'online', rules: [] }
    this._timer = null
    this._last = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
    if (!Array.isArray(this.config.rules)) this.config.rules = []
    this._last = null // force re-apply after a config change
    this.tick()
  }

  currentTarget() {
    const d = new Date()
    const nowMin = d.getHours() * 60 + d.getMinutes()
    for (const rule of this.config.rules) {
      if (ruleMatches(rule, nowMin)) return rule.status
    }
    return this.config.fallback || 'online'
  }

  tick() {
    if (!this.isOnline() || !this.config.enabled) return
    const target = this.currentTarget()
    if (target === this._last) return
    try {
      this.client.user.setStatus(target)
      this._last = target
      this.emit('applied', target)
      this.log('ok', `présence : ${target}`)
    } catch (err) {
      this.log('error', `setStatus : ${err && err.message ? err.message : String(err)}`)
    }
  }

  startLoop() {
    this.stopLoop()
    this._timer = setInterval(() => this.tick(), TICK_MS)
    this.tick()
  }

  stopLoop() {
    if (this._timer) clearInterval(this._timer)
    this._timer = null
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.startLoop()
  }

  dropClient() {
    this.stopLoop()
    this._last = null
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
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)
      this.startLoop()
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
    this._last = null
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

export default TimedStatusDriver
