import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 30000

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
    this.disconnect(id)
    const client = new Client({ checkUpdate: false })
    const entry = { client, selfId: null }
    this.clients.set(id, entry)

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
          reject(new Error(err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'))
        })
      })
      client.on('error', () => {
        /* keep alive on transient socket errors */
      })
      entry.selfId = client.user ? client.user.id : null
      return { ok: true, tag: client.user ? client.user.tag : null }
    } catch (err) {
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.clients.delete(id)
      return { ok: false, error: err.message }
    }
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
    try {
      if (entry.client) entry.client.destroy()
    } catch {
      /* noop */
    }
    this.clients.delete(id)
  }

  stopAll() {
    for (const id of [...this.clients.keys()]) this.disconnect(id)
  }
}

export default ServerManager
