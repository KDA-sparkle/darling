import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { resolveIdentifyProperties } from '../discord/clientIdentity'

const CONNECT_TIMEOUT_MS = 75000

/**
 * The selfbot connection hub: keeps AT MOST ONE live selfbot login per account,
 * shared by every feature that needs it, reference-counted by consumer id. The
 * first feature to acquire(account) opens the connection; the last one to
 * release(account) closes it. This replaces the old "one new Client() per
 * module" model, which stacked a separate login for every active script on the
 * same token (rate limits, account flags).
 *
 * The IDENTIFY properties come from ../discord/clientIdentity, resolved live so
 * the whole client tuple (version, build, UA, OS) matches the REST side; the
 * library's own stale defaults never leak into the payload.
 *
 * Emits 'change' (with a snapshot) whenever a connection appears, changes state
 * or goes away, so the Selfbot panel can live-update.
 */
class SelfbotHub extends EventEmitter {
  constructor() {
    super()
    // accountId -> { client, link, tag, error, users:Set<string>, connecting:Promise|null }
    this.conns = new Map()
  }

  snapshot() {
    return Array.from(this.conns.entries()).map(([accountId, c]) => ({
      accountId,
      link: c.link,
      tag: c.tag,
      error: c.error,
      users: Array.from(c.users)
    }))
  }

  statusOf(accountId) {
    const c = this.conns.get(accountId)
    return c
      ? { link: c.link, tag: c.tag, error: c.error }
      : { link: 'offline', tag: null, error: null }
  }

  /** The ready shared client for an account, or null when not online. */
  get(accountId) {
    const c = this.conns.get(accountId)
    return c && c.link === 'online' && c.client ? c.client : null
  }

  /**
   * Best-effort live profile of a connected account (avatar, counts, nitro),
   * read straight off the shared client. Every field is guarded: whatever the
   * selfbot library does not expose simply comes back null/0 instead of
   * throwing. Returns null when the account is not online.
   */
  profile(accountId) {
    const client = this.get(accountId)
    if (!client) return null
    const u = client.user || null
    const out = { tag: null, username: null, id: null, avatarUrl: null, nitro: 0, guilds: 0, friends: 0 }
    try { out.tag = u && u.tag ? u.tag : null } catch { /* noop */ }
    try { out.username = u && u.username ? u.username : null } catch { /* noop */ }
    try { out.id = u && u.id ? u.id : null } catch { /* noop */ }
    try {
      if (u && typeof u.displayAvatarURL === 'function') out.avatarUrl = u.displayAvatarURL({ size: 128 })
      else if (u && typeof u.avatarURL === 'function') out.avatarUrl = u.avatarURL({ size: 128 })
    } catch { /* noop */ }
    try { out.nitro = u && typeof u.premiumType === 'number' ? u.premiumType : 0 } catch { /* noop */ }
    try { out.guilds = client.guilds && client.guilds.cache ? client.guilds.cache.size : 0 } catch { /* noop */ }
    try {
      const rel = client.relationships
      if (rel && rel.friendCache && typeof rel.friendCache.size === 'number') {
        out.friends = rel.friendCache.size
      } else if (rel && rel.cache && typeof rel.cache.forEach === 'function') {
        let n = 0
        rel.cache.forEach((v) => {
          if (v === 'FRIEND' || v === 1) n++
        })
        out.friends = n
      }
    } catch { /* noop */ }
    return out
  }

  _emitChange() {
    this.emit('change', this.snapshot())
  }

  /**
   * Register `consumerId` as a user of `accountId` and make sure a shared client
   * is (being) connected. Returns { ok, client?, tag?, error? }. Safe to call
   * from several features at once: they all await the same single login.
   */
  async acquire(accountId, consumerId, token) {
    if (!accountId || !token) return { ok: false, error: 'compte/token manquant' }
    let c = this.conns.get(accountId)
    if (!c) {
      c = { client: null, link: 'offline', tag: null, error: null, users: new Set(), connecting: null }
      this.conns.set(accountId, c)
    }
    c.users.add(consumerId)

    if (c.link === 'online' && c.client) {
      this._emitChange()
      return { ok: true, client: c.client, tag: c.tag }
    }
    if (c.connecting) {
      this._emitChange()
      return c.connecting
    }
    c.connecting = this._connect(accountId, c, token).finally(() => {
      c.connecting = null
    })
    return c.connecting
  }

  async _connect(accountId, c, token) {
    c.link = 'connecting'
    c.error = null
    this._emitChange()
    // Live client card (cordapi), same build as the REST side. resolveIdentify-
    // Properties never rejects: it falls back to the frozen set on its own.
    const properties = await resolveIdentifyProperties()
    const client = new Client({
      checkUpdate: false,
      ws: { capabilities: 161, properties }
    })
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
      // Released while still logging in, possibly re-acquired since under a new
      // entry: destroy this login and leave the newer entry alone.
      const stale = this.conns.get(accountId) !== c
      if (stale || c.users.size === 0) {
        try {
          client.destroy()
        } catch {
          /* noop */
        }
        if (!stale) {
          this.conns.delete(accountId)
          this._emitChange()
        }
        return { ok: false, error: 'aborted' }
      }
      c.client = client
      c.link = 'online'
      c.tag = client.user ? client.user.tag : null
      c.error = null
      this._emitChange()
      return { ok: true, client, tag: c.tag }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      if (this.conns.get(accountId) !== c) return { ok: false, error: 'aborted' }
      c.client = null
      c.link = 'error'
      c.tag = null
      c.error = msg
      this._emitChange()
      return { ok: false, error: msg }
    }
  }

  /** Drop one consumer. When the last one leaves, the shared login is closed. */
  release(accountId, consumerId) {
    const c = this.conns.get(accountId)
    if (!c) return
    c.users.delete(consumerId)
    if (c.users.size === 0) this._teardown(accountId)
    else this._emitChange()
  }

  _teardown(accountId) {
    const c = this.conns.get(accountId)
    if (!c) return
    if (c.client) {
      try {
        c.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.conns.delete(accountId)
    this._emitChange()
  }

  disconnectAll() {
    for (const accountId of Array.from(this.conns.keys())) this._teardown(accountId)
  }
}

export const hub = new SelfbotHub()
export default hub