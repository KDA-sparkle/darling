import { EventEmitter } from 'node:events'
import { hub } from '../../selfbot/hub.js'

// Shared-login consumer id for the hub (one gateway per account, shared).
const CONSUMER = 'servermgr'

/**
 * Connects a selfbot client on demand to enumerate the account's guilds (with
 * join date + member count) and leave selected ones. Mirrors the Onliner/Stats
 * drivers. One client per account id, kept alive while the page is open.
 */
class ServerManager extends EventEmitter {
  constructor() {
    super()
    this.clients = new Map() // id -> { client, selfId }
  }

  isConnected(id) {
    return this.clients.has(id)
  }

  async connect(id, token) {
    // Already connected and ready for this account? Reuse it.
    const existing = this.clients.get(id)
    if (existing && existing.client && existing.client.user) {
      return { ok: true, tag: existing.client.user.tag, reused: true }
    }

    this.disconnect(id)
    const entry = { client: null, selfId: null }
    this.clients.set(id, entry)

    // Use the account's ONE shared gateway via the hub instead of opening our
    // own: a second concurrent login for the same token gets it reset.
    const r = await hub.acquire(id, CONSUMER, token)

    if (this.clients.get(id) !== entry) {
      // A newer connect() for this account owns the hold: releasing would drop it.
      if (r.ok && !this.clients.has(id)) {
        try {
          hub.release(id, CONSUMER)
        } catch {
          /* noop */
        }
      }
      return { ok: false, error: 'aborted' }
    }

    if (!r.ok || !r.client) {
      this.clients.delete(id)
      try {
        hub.release(id, CONSUMER)
      } catch {
        /* noop */
      }
      return { ok: false, error: r.error || 'connexion échouée' }
    }

    entry.client = r.client
    entry.selfId = r.client.user ? r.client.user.id : null
    return { ok: true, tag: r.client.user ? r.client.user.tag : null }
  }

  guilds(id) {
    const entry = this.clients.get(id)
    if (!entry || !entry.client) return []
    const self = entry.selfId
    const out = []
    for (const g of entry.client.guilds.cache.values()) {
      let icon = null
      try {
        icon = typeof g.iconURL === 'function' ? g.iconURL({ format: 'png', size: 64 }) : null
      } catch {
        icon = null
      }
      out.push({
        id: g.id,
        name: g.name || g.id,
        icon,
        memberCount: typeof g.memberCount === 'number' ? g.memberCount : null,
        joinedAt: typeof g.joinedTimestamp === 'number' ? g.joinedTimestamp : null,
        owner: !!(self && g.ownerId && g.ownerId === self)
      })
    }
    return out
  }

  async leave(id, guildId) {
    const entry = this.clients.get(id)
    if (!entry || !entry.client) throw new Error('non connecté')
    const g = entry.client.guilds.cache.get(guildId)
    if (!g) return // already gone
    if (entry.selfId && g.ownerId === entry.selfId) {
      throw new Error('propriétaire : impossible de quitter son propre serveur')
    }
    await g.leave()
  }

  disconnect(id) {
    const entry = this.clients.get(id)
    if (!entry) return
    this.clients.delete(id)
    // servermgr adds no persistent listeners, so just release our hold; the hub
    // closes the shared login only when the last script on this account leaves.
    try {
      hub.release(id, CONSUMER)
    } catch {
      /* noop */
    }
  }

  stopAll() {
    for (const id of [...this.clients.keys()]) this.disconnect(id)
  }
}

export default ServerManager
