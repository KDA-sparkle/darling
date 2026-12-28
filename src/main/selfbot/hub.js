import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { resolveIdentifyProperties } from '../discord/clientIdentity'

const CONNECT_TIMEOUT_MS = 75000
// Auto-heal loop guard: at most HEAL_MAX silent re-logins per account inside a
// rolling HEAL_WINDOW_MS. A token that keeps dying this fast means the account
// is being actively killed by Discord; looping would only speed up a ban, so we
// stop and let the user act instead.
const HEAL_WINDOW_MS = 10 * 60 * 1000
const HEAL_MAX = 3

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
    // Optional async (accountId) => fresh token | null, set by the main process.
    // Lets a dead token be re-minted silently from the account's web session,
    // so a connected account heals itself instead of staying "Token invalide".
    this._refresher = null
    // accountId -> inflight refresh, so N modules sharing one account trigger at
    // most ONE silent re-login at a time.
    this._refreshing = new Map()
  }

  /** Wire the silent token-refresh used when a login is rejected as invalid. */
  setRefresher(fn) {
    this._refresher = typeof fn === 'function' ? fn : null
  }

  /** Mint a fresh token for an account from its web session, deduped per
   *  account. Returns the new token, or null when no refresh is possible. */
  async _refreshToken(accountId) {
    if (!this._refresher) return null
    let p = this._refreshing.get(accountId)
    if (!p) {
      p = Promise.resolve()
        .then(() => this._refresher(accountId))
        .catch(() => null)
        .finally(() => this._refreshing.delete(accountId))
      this._refreshing.set(accountId, p)
    }
    return p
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

  // One login attempt on a brand-new client. Resolves with the ready client, or
  // rejects with an Error whose `.tokenInvalid` says Discord refused the token.
  async _attempt(token) {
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
          const invalid = !!(err && err.code === 'TOKEN_INVALID')
          const base = invalid ? 'Token invalide.' : (err && err.message) || 'login échoué'
          const e2 = new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base)
          e2.tokenInvalid = invalid
          reject(e2)
        })
      })
      return client
    } catch (err) {
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      throw err
    }
  }

  async _connect(accountId, c, token) {
    c.link = 'connecting'
    c.error = null
    this._emitChange()
    let client
    try {
      try {
        client = await this._attempt(token)
      } catch (err) {
        // Dead token: mint a fresh one from the account's web session and retry
        // once, silently. Connect once and it keeps itself alive, like a real
        // client. If no session (or it is gone too), surface the original error.
        if (!err || !err.tokenInvalid) throw err
        const fresh = await this._refreshToken(accountId)
        if (!fresh || fresh === token) throw err
        client = await this._attempt(fresh)
      }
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
      // Discord killed this live session (token invalidated mid-use): heal it
      // silently so the account stays connected, like a real client would.
      client.once('invalidated', () => {
        void this._healInvalidated(accountId, client)
      })
      this._emitChange()
      return { ok: true, client, tag: c.tag }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      if (client) {
        try {
          client.destroy()
        } catch {
          /* noop */
        }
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

  // A live login was invalidated by Discord. Mint a fresh token from the
  // account's web session and reconnect in place, so consumers follow onto the
  // new client (they re-attach on the 'change' event). Bounded by HEAL_MAX to
  // avoid a ban-inducing re-login loop when the account is being actively killed.
  async _healInvalidated(accountId, deadClient) {
    const c = this.conns.get(accountId)
    // Not current, nobody wants it, or already replaced: nothing to heal.
    if (!c || c.client !== deadClient || c.users.size === 0) return
    c.client = null
    if (!this._refresher) {
      c.link = 'error'
      c.tag = null
      c.error = 'Token invalide.'
      this._emitChange()
      return
    }
    const now = Date.now()
    if (!c.healWindowStart || now - c.healWindowStart > HEAL_WINDOW_MS) {
      c.healWindowStart = now
      c.healCount = 0
    }
    if (c.healCount >= HEAL_MAX) {
      c.link = 'error'
      c.tag = null
      c.error = 'Token invalide (reconnexion auto suspendue, reconnecte-toi).'
      this._emitChange()
      return
    }
    c.healCount++
    c.link = 'connecting'
    c.tag = null
    c.error = null
    this._emitChange()
    const fresh = await this._refreshToken(accountId)
    const cur = this.conns.get(accountId)
    if (!cur || cur !== c || c.users.size === 0) return
    if (!fresh) {
      c.link = 'error'
      c.error = 'Session expirée, reconnecte-toi.'
      this._emitChange()
      return
    }
    if (!c.connecting) {
      c.connecting = this._connect(accountId, c, fresh).finally(() => {
        c.connecting = null
      })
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