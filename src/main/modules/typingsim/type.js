import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const TYPE_INTERVAL_MS = 8000

/**
 * Keeps ONE selfbot account connected and holds the "is typing…" indicator alive
 * in a chosen channel. Emits 'status','log','run'.
 */
class TypingSimDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.run = { running: false, channelId: null, channelName: null, forever: false, endsAt: null }
    this._timer = null
    this._endTimer = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  emitRun() {
    this.emit('run', { ...this.run })
  }

  async start(channelId, seconds) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    const id = String(channelId || '').replace(/[<#>]/g, '').trim()
    if (!/^\d{5,25}$/.test(id)) return { ok: false, error: 'Salon invalide' }

    let channel
    try {
      channel = await this.client.channels.fetch(id)
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) }
    }
    if (!channel || typeof channel.sendTyping !== 'function') {
      return { ok: false, error: 'Salon introuvable ou non textuel' }
    }

    this.stop(true)
    const forever = !seconds || seconds <= 0
    this.run = {
      running: true,
      channelId: id,
      channelName: channel.name || (channel.recipient && channel.recipient.username) || id,
      forever,
      endsAt: forever ? null : Date.now() + seconds * 1000
    }

    const sendOnce = async () => {
      try {
        await channel.sendTyping()
      } catch (err) {
        this.log('error', `typing : ${err && err.message ? err.message : String(err)}`)
      }
    }
    void sendOnce()
    this._timer = setInterval(sendOnce, TYPE_INTERVAL_MS)
    if (!forever) {
      this._endTimer = setTimeout(() => {
        this.log('ok', 'durée écoulée, arrêt')
        this.stop()
      }, seconds * 1000)
    }
    this.log('love', `typing dans #${this.run.channelName}${forever ? ' (sans limite)' : ` pendant ${seconds}s`} ♥`)
    this.emitRun()
    return { ok: true }
  }

  stop(silent) {
    if (this._timer) clearInterval(this._timer)
    if (this._endTimer) clearTimeout(this._endTimer)
    this._timer = null
    this._endTimer = null
    const was = this.run.running
    this.run = { running: false, channelId: null, channelName: null, forever: false, endsAt: null }
    if (!silent) {
      if (was) this.log('ok', 'typing arrêté')
      this.emitRun()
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
    this.stop(true)
    this.client = null
  }

  disconnect() {
    this.stop(true)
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

export default TypingSimDriver
