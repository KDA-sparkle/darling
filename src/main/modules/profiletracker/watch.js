import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { makeFail } from '../../selfbot/loggerKit.js'

const CONNECT_TIMEOUT_MS = 75000
const CDN = 'https://cdn.discordapp.com'

/**
 * Keeps ONE selfbot account connected and detects avatar changes of chosen users.
 * Emits 'status','log','change' ({userId,userName,oldUrl,newUrl}); the index does
 * the actual image download / save.
 */
class ProfileTrackerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.fail = makeFail(this)
    this.config = { targets: [] }
    this._onUpdate = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
    if (!Array.isArray(this.config.targets)) this.config.targets = []
  }

  avatarUrl(user, hash) {
    if (!hash) return null
    const ext = String(hash).startsWith('a_') ? 'gif' : 'png'
    return `${CDN}/avatars/${user.id}/${hash}.${ext}?size=512`
  }

  attach() {
    this.detach()
    this._onUpdate = (oldUser, newUser) => {
      try {
        const uid = newUser ? String(newUser.id) : null
        if (!uid || !this.config.targets.includes(uid)) return
        // Profile not known before: there is no old avatar to compare with.
        if (!oldUser || oldUser.partial) return
        const oldHash = oldUser ? oldUser.avatar : null
        const newHash = newUser ? newUser.avatar : null
        if (oldHash === newHash) return
        this.emit('change', {
          userId: uid,
          userName: newUser.tag || newUser.username || uid,
          oldUrl: this.avatarUrl(newUser, oldHash),
          newUrl: this.avatarUrl(newUser, newHash)
        })
        this.log('love', `avatar changé : ${newUser.tag || uid} ♥`)
      } catch (err) {
        this.fail('changement d’avatar', err)
      }
    }
    this.client.on('userUpdate', this._onUpdate)
  }

  detach() {
    if (!this.client) return
    if (this._onUpdate) this.client.off('userUpdate', this._onUpdate)
    this._onUpdate = null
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

export default ProfileTrackerDriver
