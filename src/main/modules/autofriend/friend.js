import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
// Relationship type values from the gateway: 1 friend, 2 blocked,
// 3 pending-incoming, 4 pending-outgoing.
const PENDING_INCOMING = 3

/**
 * Keeps ONE selfbot account connected and, while enabled, auto-accepts incoming
 * friend requests and sends an optional welcome DM. Emits 'status', 'accepted',
 * 'log'.
 */
class AutoFriendDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.enabled = false
    this.message = ''
    this._rel = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    this._rel = (id) => {
      this.handle(id).catch(() => {})
    }
    this.client.on('relationshipAdd', this._rel)
  }

  detach() {
    if (this.client && this._rel) this.client.off('relationshipAdd', this._rel)
    this._rel = null
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.attach()
  }

  dropClient() {
    this.detach()
    this.client = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setEnabled(on) {
    this.enabled = !!on
  }

  setMessage(m) {
    this.message = String(m || '')
  }

  async handle(id) {
    if (!this.enabled || !this.isOnline()) return
    try {
      const type = this.client.relationships.cache.get(id)
      if (type !== PENDING_INCOMING) return
      await this.client.relationships.addFriend(id)
      let name = String(id)
      try {
        const user = await this.client.users.fetch(id)
        name = user.username || name
        if (this.message.trim()) {
          const client = this.client
          await new Promise((r) => setTimeout(r, 1500))
          // Disabled, disconnected or account switched meanwhile: no DM.
          if (this.enabled && this.client === client) await user.send(this.message)
        }
      } catch {
        /* DM may be closed; accepting still worked */
      }
      this.emit('accepted', { user: name })
      this.log('love', `ami accepté : ${name} ♥`)
    } catch (err) {
      this.log('warn', `échec acceptation : ${err && err.message ? err.message : err}`)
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

export default AutoFriendDriver
