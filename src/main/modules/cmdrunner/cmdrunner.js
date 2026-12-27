import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const INTERVAL_FLOOR = 5

/**
 * Keeps ONE selfbot account connected and, while enabled, sends user-defined
 * messages to their channels on individual timers. Emits 'status', 'log',
 * 'sent' ({id, at}).
 */
class CmdRunnerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.enabled = false
    this.timers = new Map()
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
    if (this.enabled && this.isOnline()) this.restart()
  }

  setEnabled(on) {
    this.enabled = !!on
    if (this.enabled && this.isOnline()) this.restart()
    else this.stopAll()
  }

  stopAll() {
    for (const h of this.timers.values()) clearTimeout(h)
    this.timers.clear()
  }

  restart() {
    this.stopAll()
    const cmds = (this.config && this.config.commands) || []
    for (const cmd of cmds) {
      if (cmd && cmd.enabled && cmd.channelId && cmd.text) this.schedule(cmd)
    }
  }

  nextDelayMs(cmd) {
    const base = Math.max(INTERVAL_FLOOR, Number(cmd.intervalSec) || INTERVAL_FLOOR)
    const jitter = Math.max(0, Number(cmd.jitterSec) || 0)
    return (base + Math.random() * jitter) * 1000
  }

  schedule(cmd) {
    const h = setTimeout(() => this.fire(cmd), this.nextDelayMs(cmd))
    this.timers.set(cmd.id, h)
  }

  async fire(cmd) {
    this.timers.delete(cmd.id)
    if (!this.enabled || !this.isOnline()) return
    // Re-read the live command in case config changed.
    const live = ((this.config && this.config.commands) || []).find((c) => c.id === cmd.id)
    if (!live || !live.enabled || !live.channelId || !live.text) return

    const client = this.client
    try {
      let channel = this.client.channels.cache.get(live.channelId)
      if (!channel) channel = await this.client.channels.fetch(live.channelId)
      if (!channel || typeof channel.send !== 'function') {
        this.log('error', `${live.label || live.text} : salon introuvable (${live.channelId}).`)
      } else {
        if (live.typing && typeof channel.sendTyping === 'function') {
          try {
            await channel.sendTyping()
            await new Promise((r) => setTimeout(r, 1000 + Math.random() * 2500))
          } catch {
            /* noop */
          }
        }
        // Disabled, disconnected or account switched while typing: send nothing.
        if (!this.enabled || !this.isOnline() || this.client !== client) return
        await channel.send(live.text)
        this.emit('sent', { id: live.id, at: Date.now() })
        this.log('ok', `envoyé : ${live.label || live.text}`)
      }
    } catch (err) {
      this.log('warn', `${live.label || live.text} : ${err && err.message ? err.message : err}`)
    }

    // A restart() during the send already re-armed this command: don't double it.
    if (this.enabled && this.isOnline() && !this.timers.has(cmd.id)) this.schedule(live)
  }

  useClient(client) {
    this.dropClient()
    this.client = client
    if (this.enabled) this.restart()
  }

  dropClient() {
    this.stopAll()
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
      if (this.enabled) this.restart()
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
    this.stopAll()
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

export default CmdRunnerDriver
