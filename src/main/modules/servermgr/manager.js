import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

// A selfbot IDENTIFY on a large account (hundreds of guilds) can take a while to
// reach 'ready', especially when another module already holds a gateway session
// for the same account (Discord serialises IDENTIFY per account). 30s was too
// tight and produced false "timeout" failures; 75s covers big accounts.
const CONNECT_TIMEOUT_MS = 75000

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
    // Already connected and ready for this account? Reuse it instead of opening a
    // second gateway session — a concurrent fresh IDENTIFY for the same account
    // tends to hang behind the first one and time out.
    const existing = this.clients.get(id)
    if (existing && existing.client && existing.client.user) {
      return { ok: true, tag: existing.client.user.tag, reused: true }
    }

    this.disconnect(id)
    const client = new Client({ checkUpdate: false })
    const entry = { client, selfId: null }
    this.clients.set(id, entry)

    // Capture the real reason behind a silent hang (captcha, auth fail, etc.).
    let lastDiag = null
    const onErr = (e) => {
      lastDiag = e && e.message ? e.message : String(e)
    }
    client.on('error', onErr)
    client.on('warn', onErr)
    client.on('shardError', onErr)
    if (client.ws && typeof client.ws.on === 'function') {
      client.ws.on('close', (code) => {
        lastDiag = `gateway fermée (code ${code})`
      })
    }

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(lastDiag ? `timeout — ${lastDiag}` : 'Discord ne répond pas (timeout). Token expiré, captcha, ou réseau bloqué ?')),
          CONNECT_TIMEOUT_MS
        )
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          const msg = err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || lastDiag || 'login échoué'
          reject(new Error(msg))
        })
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
