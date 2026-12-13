import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const OWO_BOT_ID = '408785106942164992'
const FLOOR = 16
const CAPTCHA_RE = /captcha|verif|human|owobot\.com\/captcha|link\.owo/i
const RESUME_RE = /thank|verified|correct|good human|no longer|you may continue/i

/**
 * Keeps ONE selfbot account connected and farms the OwO bot (hunt/battle/daily/
 * sell) on randomized timers, pausing on captcha. Emits: 'status', 'log',
 * 'count', 'paused', 'startedAt'.
 */
class UwuFarmDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.config = null
    this.paused = false
    this.timers = {}
    this.lastDaily = 0
    this._msg = null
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
    if (this.enabled) this.startLoops()
  }

  dropClient() {
    this.stopLoops()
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
    if (on) {
      if (this.isOnline()) this.startLoops()
    } else {
      this.stopLoops()
    }
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  rand(lo, hi) {
    const a = Math.max(FLOOR, Number(lo) || FLOOR)
    const b = Math.max(a, Number(hi) || a)
    return (a + Math.random() * (b - a)) * 1000
  }

  async channel() {
    const id = String((this.config && this.config.channelId) || '').trim()
    if (!id) return null
    try {
      return this.client.channels.cache.get(id) || (await this.client.channels.fetch(id))
    } catch {
      return null
    }
  }

  async send(text) {
    if (this.paused || !this.enabled || !this.isOnline()) return false
    const ch = await this.channel()
    if (!ch || typeof ch.send !== 'function') {
      this.log('error', 'salon introuvable, farm en pause. Vérifie l’identifiant du salon.')
      return false
    }
    try {
      await ch.send(text)
      return true
    } catch (err) {
      this.log('warn', `envoi "${text}" échoué : ${err && err.message ? err.message : err}`)
      return false
    }
  }

  startLoops() {
    this.stopLoops()
    const c = this.config
    if (!c) return
    this.emit('startedAt', Date.now())
    const space = c.prefixSpace !== false

    const schedule = (name, delay, fn) => {
      this.timers[name] = setTimeout(async () => {
        if (this.enabled && this.isOnline()) {
          await fn()
        }
        if (this.enabled) schedule(name, this.nextDelay(name), fn)
      }, delay)
    }

    if (c.hunt) {
      schedule('hunt', this.rand(c.huntLo, c.huntHi), async () => {
        if (await this.send(space ? 'owo hunt' : 'owoh')) this.emit('count', 'hunt')
      })
    }
    if (c.battle) {
      schedule('battle', this.rand(c.battleLo, c.battleHi), async () => {
        if (await this.send(space ? 'owo battle' : 'owob')) this.emit('count', 'battle')
      })
    }
    if (c.sell) {
      const ms = Math.max(1, Number(c.sellEveryMin) || 30) * 60_000
      this.timers.sell = setInterval(async () => {
        if (this.enabled && this.isOnline() && (await this.send('owo sell all'))) this.emit('count', 'sell')
      }, ms)
    }
    if (c.daily) {
      // check hourly whether a day has passed
      this.timers.daily = setInterval(async () => {
        if (!this.enabled || !this.isOnline()) return
        if (Date.now() - this.lastDaily > 23 * 3600_000) {
          if (await this.send('owo daily')) {
            this.lastDaily = Date.now()
            this.emit('count', 'daily')
          }
        }
      }, 3600_000)
      // kick one shortly after start
      this.timers.dailyKick = setTimeout(async () => {
        if (this.enabled && Date.now() - this.lastDaily > 23 * 3600_000 && (await this.send('owo daily'))) {
          this.lastDaily = Date.now()
          this.emit('count', 'daily')
        }
      }, 8000)
    }
  }

  nextDelay(name) {
    const c = this.config || {}
    if (name === 'hunt') return this.rand(c.huntLo, c.huntHi)
    if (name === 'battle') return this.rand(c.battleLo, c.battleHi)
    return this.rand(18, 24)
  }

  stopLoops() {
    for (const k of Object.keys(this.timers)) {
      clearTimeout(this.timers[k])
      clearInterval(this.timers[k])
    }
    this.timers = {}
  }

  onMessage(message) {
    try {
      if (!this.enabled || !this.isOnline()) return
      if (!message || !message.author || String(message.author.id) !== OWO_BOT_ID) return
      const c = this.config
      if (c && c.channelId && String(message.channel.id) !== String(c.channelId)) return

      const content = `${message.content || ''} ${(message.embeds || [])
        .map((e) => `${e.title || ''} ${e.description || ''}`)
        .join(' ')}`
      let mentionsMe = false
      try {
        mentionsMe = message.mentions && message.mentions.has && message.mentions.has(this.client.user)
      } catch {
        mentionsMe = false
      }

      if (!this.paused && mentionsMe && CAPTCHA_RE.test(content)) {
        this.paused = true
        this.emit('paused', true)
        const ping = c && c.pingOnCaptcha ? ' @toi' : ''
        this.log('captcha', `captcha détecté, farm en PAUSE${ping}. Résous-le sur Discord, la reprise est automatique.`)
        return
      }
      if (this.paused && RESUME_RE.test(content)) {
        this.paused = false
        this.emit('paused', false)
        this.log('done', 'captcha résolu, reprise du farm.')
      }
    } catch {
      /* noop */
    }
  }

  resume() {
    if (this.paused) {
      this.paused = false
      this.emit('paused', false)
      this.log('info', 'reprise manuelle du farm.')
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
    this.stopLoops()
    this.detach()
    this.paused = false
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

export default UwuFarmDriver
