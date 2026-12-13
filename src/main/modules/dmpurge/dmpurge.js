import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const DELETE_DELAY_MS = 750
const MAX_AMOUNT = 500

/**
 * Keeps ONE selfbot account connected and, on demand, deletes YOUR OWN messages
 * in a given channel up to `amount`. Emits: 'status', 'log', 'progress'.
 */
class DmPurgeDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.running = false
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

  // DM Purge has no persistent "on" behaviour; connection alone makes it ready.
  setEnabled() {}

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  progress(scanned, deleted, failed, target) {
    this.emit('progress', { running: this.running, scanned, deleted, failed, target })
  }

  async purge() {
    if (this.running) {
      this.log('warn', 'un nettoyage est déjà en cours.')
      return
    }
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    const c = this.config || {}
    const channelId = String(c.channelId || '').trim()
    const amount = Math.max(1, Math.min(MAX_AMOUNT, Number(c.amount) || 0))
    if (!channelId) {
      this.log('error', 'indique un identifiant de salon.')
      return
    }

    let channel
    try {
      channel = this.client.channels.cache.get(channelId) || (await this.client.channels.fetch(channelId))
    } catch {
      channel = null
    }
    if (!channel || typeof channel.messages?.fetch !== 'function') {
      this.log('error', 'salon introuvable ou inaccessible.')
      return
    }

    this.running = true
    this.cancel = false
    const selfId = this.client.user.id
    let scanned = 0
    let deleted = 0
    let failed = 0
    const scanCap = Math.min(amount * 5, 2000)
    this.log('info', `recherche de tes messages (max ${amount})...`)
    this.progress(0, 0, 0, amount)

    try {
      let before
      while (deleted < amount && scanned < scanCap && !this.cancel) {
        const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) })
        if (!batch || batch.size === 0) break
        const arr = [...batch.values()]
        before = arr[arr.length - 1].id
        for (const msg of arr) {
          if (deleted >= amount || this.cancel) break
          scanned += 1
          if (!msg.author || msg.author.id !== selfId) continue
          try {
            await msg.delete()
            deleted += 1
            if (deleted % 5 === 0) this.progress(scanned, deleted, failed, amount)
            await new Promise((r) => setTimeout(r, DELETE_DELAY_MS))
          } catch (err) {
            failed += 1
            this.log('warn', `suppression échouée : ${err && err.message ? err.message : err}`)
          }
        }
      }
    } catch (err) {
      this.log('error', `nettoyage : ${err && err.message ? err.message : err}`)
    }

    this.running = false
    this.progress(scanned, deleted, failed, amount)
    const stopped = this.cancel ? ' (arrêté)' : ''
    this.log('done', `terminé${stopped} : ${deleted} message(s) supprimé(s)${failed ? `, ${failed} échec(s)` : ''}.`)
    this.cancel = false
  }

  stop() {
    if (this.running) {
      this.cancel = true
      this.log('info', 'arrêt demandé...')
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
    this.cancel = true
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.running = false
    this.emit('status', { link: 'offline', tag: null, error: null })
  }
}

export default DmPurgeDriver
