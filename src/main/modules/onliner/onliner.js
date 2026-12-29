import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { hub } from '../../selfbot/hub.js'

const STATUSES = new Set(['online', 'idle', 'dnd', 'invisible'])
const PRONOUN_POOL = ['he/him', 'she/her', 'they/them']
// Shared-login consumer id for the hub (one gateway per account, shared).
const CONSUMER = 'onliner'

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
    // Drop any shared login we were already holding for this account.
    if (this.clients.has(id)) {
      this.clients.delete(id)
      try {
        hub.release(id, CONSUMER)
      } catch {
        /* noop */
      }
    }

    const entry = { id, token, client: null, tag: null, avatar: null, link: 'connecting', error: null }
    this.clients.set(id, entry)
    this.changed()

    // Acquire the ONE shared gateway for this account instead of opening our own.
    // Several active scripts on the same token used to each open a separate
    // login, which Discord treats as abuse and resets the token.
    const r = await hub.acquire(id, CONSUMER, token)

    // Turned off while connecting: don't keep a ghost holder.
    if (this.clients.get(id) !== entry) {
      // A newer connect() for this account owns the hold: releasing would drop it.
      if (r.ok && !this.clients.has(id)) {
        try {
          hub.release(id, CONSUMER)
        } catch {
          /* noop */
        }
      }
      return entry
    }

    if (r.ok && r.client) {
      await this.online(entry, r.client, profile)
    } else if (r.retrying) {
      entry.link = 'error'
      entry.error = hub.statusOf(id).error || r.error
      this.log('warn', `connexion différée : ${entry.error}`)
      this.changed()
      this.wait(entry, profile)
    } else {
      this.fail(entry, r.error)
    }
    return entry
  }

  async online(entry, client, profile) {
    entry.client = client
    entry.tag = client.user ? client.user.tag : null
    entry.avatar = client.user ? client.user.displayAvatarURL({ size: 64, format: 'png' }) : null
    entry.link = 'online'
    entry.error = null
    this.log('love', `en ligne : ${entry.tag} ♥`, entry.tag)
    this.changed()
    if (profile) await this.applyProfile(entry, profile)
  }

  fail(entry, error) {
    entry.link = 'error'
    entry.error = error || 'connexion échouée'
    this.log('error', `compte ${entry.id.slice(0, 8)} : ${entry.error}`)
    this.clients.delete(entry.id)
    try {
      hub.release(entry.id, CONSUMER)
    } catch {
      /* noop */
    }
    this.changed()
  }

  // The hub plans another try: keep our hold and follow it to its end.
  wait(entry, profile) {
    const onChange = () => {
      if (this.clients.get(entry.id) !== entry) {
        hub.off('change', onChange)
        return
      }
      const s = hub.statusOf(entry.id)
      // we release only after dropping the entry: the account was removed
      if (s.link === 'offline') {
        hub.off('change', onChange)
        this.clients.delete(entry.id)
        this.changed()
      } else if (s.link === 'online') {
        hub.off('change', onChange)
        void this.online(entry, hub.get(entry.id), profile)
      } else if (s.link === 'error' && !hub.retryPending(entry.id)) {
        hub.off('change', onChange)
        this.fail(entry, s.error)
      } else if (s.link !== entry.link || (s.error && s.error !== entry.error)) {
        entry.link = s.link
        entry.error = s.error
        this.changed()
      }
    }
    hub.on('change', onChange)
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
      this.clients.delete(id)
      // Release our hold on the shared login; the hub closes it only when the
      // last script on this account lets go.
      try {
        hub.release(id, CONSUMER)
      } catch {
        /* noop */
      }
      this.changed()
    }
  }

  async stopAll() {
    const ids = [...this.clients.keys()]
    this.clients.clear()
    for (const id of ids) {
      try {
        hub.release(id, CONSUMER)
      } catch {
        /* noop */
      }
    }
    this.changed()
  }
}

export default Onliner
