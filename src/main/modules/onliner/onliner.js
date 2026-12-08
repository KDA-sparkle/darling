import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { Client } from 'discord.js-selfbot-v13'

const STATUSES = new Set(['online', 'idle', 'dnd', 'invisible'])
const PRONOUN_POOL = ['he/him', 'she/her', 'they/them']
const CONNECT_TIMEOUT_MS = 30000

function pick(arr) {
  return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined
}

/**
 * Manages a batch of selfbot clients: connects each token, applies a randomised
 * profile, and keeps the sockets alive so the accounts stay online. Emits `log`
 * and `accounts` so the main module can forward state to the renderer.
 */
class Onliner extends EventEmitter {
  constructor() {
    super()
    // id -> { id, token, client, tag, avatar, link, error }
    this.clients = new Map()
  }

  log(level, text, tag = null) {
    this.emit('log', { level, text, tag, at: Date.now() })
  }

  changed() {
    this.emit('accounts', this.list())
  }

  list() {
    return [...this.clients.values()].map((c) => ({
      id: c.id,
      tag: c.tag,
      avatar: c.avatar,
      link: c.link,
      error: c.error
    }))
  }

  async connect(id, token, profile) {
    // Tear down any previous client for this id.
    const old = this.clients.get(id)
    if (old && old.client) {
      try {
        old.client.destroy()
      } catch {
        /* noop */
      }
    }

    const entry = { id, token, client: null, tag: null, avatar: null, link: 'connecting', error: null }
    this.clients.set(id, entry)
    this.changed()

    const client = new Client({ checkUpdate: false })
    entry.client = client

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Discord ne répond pas (timeout).')),
          CONNECT_TIMEOUT_MS
        )
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          reject(new Error(err.code === 'TOKEN_INVALID' ? 'Token invalide.' : err.message))
        })
      })

      entry.tag = client.user.tag
      entry.avatar = client.user.displayAvatarURL({ size: 64, format: 'png' })
      entry.link = 'online'
      entry.error = null
      client.on('error', () => {
        /* keep the process alive; a transient socket error is non-fatal */
      })
      this.log('love', `en ligne : ${entry.tag} ♥`, entry.tag)
      this.changed()
      if (profile) await this.applyProfile(entry, profile)
      return entry
    } catch (err) {
      entry.link = 'error'
      entry.error = err.message
      this.log('error', `${token.slice(0, 12)}… : ${err.message}`)
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.changed()
      return entry
    }
  }

  async applyProfile(entry, profile) {
    const client = entry.client
    if (!client || !client.user) return

    const updates = {}
    const bio = pick(profile.bios)
    if (bio !== undefined) updates.bio = bio
    const name = pick(profile.names)
    if (name !== undefined) updates.globalName = name
    let pronouns = profile.pronouns
    if (pronouns === 'random') pronouns = pick(PRONOUN_POOL)
    if (pronouns) updates.pronouns = pronouns

    if (Object.keys(updates).length) {
      try {
        await client.user.edit(updates)
      } catch (err) {
        this.log('warn', `édition du profil échouée (${entry.tag}) : ${err.message}`, entry.tag)
      }
    }

    const avatarPath = pick(profile.avatarPaths)
    if (avatarPath) {
      try {
        await client.user.setAvatar(readFileSync(avatarPath))
      } catch (err) {
        this.log('warn', `avatar échoué (${entry.tag}) : ${err.message}`, entry.tag)
      }
    }

    const status = STATUSES.has(profile.status) ? profile.status : 'online'
    const activity = pick(profile.activities)
    try {
      await client.user.setPresence({
        status,
        activities: activity ? [{ name: activity, type: profile.activityType || 'PLAYING' }] : []
      })
    } catch (err) {
      this.log('warn', `présence échouée (${entry.tag}) : ${err.message}`, entry.tag)
    }

    this.log('ok', `profil appliqué : ${entry.tag}`, entry.tag)
    this.changed()
  }

  async applyAll(profile) {
    for (const entry of this.clients.values()) {
      if (entry.link === 'online') await this.applyProfile(entry, profile)
    }
  }

  disconnect(id) {
    const entry = this.clients.get(id)
    if (entry) {
      try {
        entry.client?.destroy()
      } catch {
        /* noop */
      }
      this.clients.delete(id)
      this.changed()
    }
  }

  async stopAll() {
    for (const entry of this.clients.values()) {
      try {
        entry.client?.destroy()
      } catch {
        /* noop */
      }
    }
    this.clients.clear()
    this.changed()
  }
}

export default Onliner
