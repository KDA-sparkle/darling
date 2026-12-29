import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'
import { resolveIdentifyProperties } from '../discord/clientIdentity'
import { classifyError, isTransient, verdictText } from '../auth/classify'
import { authEvent, newCorr, verdictFields } from '../auth/diagnostics'
import { fp } from '../auth/fingerprint'

const CONNECT_TIMEOUT_MS = 75000
// Auto-heal loop guard: at most HEAL_MAX silent re-logins per account inside a
// rolling HEAL_WINDOW_MS. A token that keeps dying this fast means the account
// is being actively killed by Discord; looping would only speed up a ban, so we
// stop and let the user act instead.
const HEAL_WINDOW_MS = 10 * 60 * 1000
const HEAL_MAX = 3
// A login that failed for a passing reason (Cloudflare 403, network, 5xx, 429)
// is retried on its own, a few times and further apart, while some module still
// wants the account. The token is not at fault there, so it is never refreshed
// for that: a fresh token would not get past Cloudflare any better.
const RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000]

// Why an automatic refresh gave nothing, said in the account's status. The
// refresher reports either a reason of its own or the verdict kind of the
// check of the freshly minted token.
const REFRESH_FAIL = {
  'session-expired': 'Session expirée, reconnecte-toi.',
  'account-mismatch': 'Session expirée (la session web est connectée à un autre compte).',
  'same-token': 'Session expirée (la session web redonne le même token), reconnecte-toi.',
  'load-failed': 'Session expirée (réseau).',
  NETWORK: 'Session expirée (réseau).',
  SERVER: 'Session expirée (Discord en panne).',
  RATE_LIMITED: 'Session expirée (limite Discord).',
  BLOCKED: 'Session expirée (Cloudflare).',
  RESTRICTED: 'Session expirée (accès restreint par Discord).',
  INVALID_CREDENTIAL: 'Session expirée (révoquée).'
}
// A renewal that failed for one of these says nothing about the web session: it
// is tried again later, and the stored token is not declared revoked.
const RENEW_LATER = { NETWORK: 'réseau', SERVER: 'Discord en panne', RATE_LIMITED: 'limite Discord', BLOCKED: 'Cloudflare' }
function passingFailure(error, verdict) {
  const kind = verdict ? verdict.kind : error === 'load-failed' ? 'NETWORK' : error
  return RENEW_LATER[kind] ? { retryAfterMs: 0, ...verdict, kind } : null
}
const laterText = (v) => `Renouvellement de session reporté (${RENEW_LATER[v.kind]}).`
const askedDelay = (v) => (v.kind === 'RATE_LIMITED' ? v.retryAfterMs : 0)
const withRetry = (msg, delay) => (delay ? `${msg} Nouvel essai dans ${Math.round(delay / 1000)} s.` : msg)

// destroy() alone does not stop the library's own retry loop while the gateway
// never answered: it would keep opening sockets beside our next attempt.
function discard(client) {
  try {
    client.destroy()
  } catch {
    /* noop */
  }
  if (client.ws) client.ws.createShards = client.ws.reconnect = async () => false
}

function refreshFailText(error) {
  if (!error || error === 'no-session') return 'Token invalide.'
  return REFRESH_FAIL[error] || `Session expirée (${error}).`
}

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
    // Optional async (accountId) => { token, error } | token | null, set by the
    // main process. Lets a dead token be re-minted silently from the account's
    // web session, so a connected account heals itself instead of staying
    // "Token invalide". It is single-flight per account on its own side: the
    // hub keeps no second dedup of its own.
    this._refresher = null
    this._tokenOf = null
    // accountId -> { start, count }: the heal budget. Kept here, not on the
    // connection, so turning a module off and on does not reset it.
    this._heals = new Map()
    // accountId -> { count, timer }: pending retry of a login that failed for a
    // passing reason. Cleared once the account is online or released.
    this._retries = new Map()
    // accountId -> when the delay Discord asked for ends. Outlives the
    // connection: turning a module off and on does not shorten it.
    this._holds = new Map()
  }

  /** Wire the silent token-refresh used when a login is rejected as invalid. */
  setRefresher(fn) {
    this._refresher = typeof fn === 'function' ? fn : null
  }

  /** Reads the account's saved token, so a later retry does not use one the user
   *  has replaced since. */
  setTokenSource(fn) {
    this._tokenOf = typeof fn === 'function' ? fn : null
  }

  /** True while a later try is planned for this account. */
  retryPending(accountId) {
    const r = this._retries.get(accountId)
    return !!(r && r.timer)
  }

  /** Ask the injected refresher for a fresh token. Resolves { token, error }:
   *  token null when no refresh is possible, with the reason kept (a bare
   *  string / null, the older contract, is still accepted). */
  async _askRefresher(accountId) {
    if (!this._refresher) return { token: null, error: 'no-session' }
    try {
      const r = await this._refresher(accountId)
      if (typeof r === 'string' && r) return { token: r, error: null }
      if (r && typeof r === 'object') return { token: r.token || null, error: r.token ? null : r.error || 'refresh-failed', verdict: r.token ? null : r.verdict || null }
      return { token: null, error: 'refresh-failed' }
    } catch (err) {
      return { token: null, error: (err && err.message) || 'refresh-failed' }
    }
  }

  // One structured line per login outcome, with the operation's corr, and the
  // outcome for the vault (lastOkAt / lastFailAt / revokedAt).
  _report(accountId, corr, outcome, token, verdict, extra = {}) {
    authEvent({
      severity: outcome === 'ok' ? 'info' : 'warn',
      component: 'hub',
      operation: extra.operation || 'login',
      corr,
      accountId,
      fp: token ? fp(token) : null,
      ...(verdict ? verdictFields(verdict) : {}),
      recoveryAction: extra.recoveryAction || null,
      recoveryResult: extra.recoveryResult || null,
      message: extra.message || null
    })
    const user = extra.userId && token ? { id: extra.userId, fp: fp(token) } : null
    this.emit('auth', user ? { accountId, outcome, user } : { accountId, outcome })
  }

  _clearRetry(accountId) {
    const r = this._retries.get(accountId)
    if (r && r.timer) clearTimeout(r.timer)
    this._retries.delete(accountId)
  }

  // Plan the next try of a login that failed for a passing reason. Returns the
  // delay, or 0 when the budget is spent (the error then stays, as before).
  _scheduleRetry(accountId, c, minDelayMs) {
    if (minDelayMs) this._holds.set(accountId, Date.now() + minDelayMs)
    const r = this._retries.get(accountId) || { count: 0, timer: null }
    if (r.count >= RETRY_DELAYS_MS.length) return 0
    const delay = Math.max(RETRY_DELAYS_MS[r.count], minDelayMs || 0)
    r.count++
    if (r.timer) clearTimeout(r.timer)
    r.timer = setTimeout(() => {
      r.timer = null
      const cur = this.conns.get(accountId)
      if (cur !== c || c.users.size === 0 || c.connecting || c.link !== 'error' || !c.token) return
      const saved = this._tokenOf ? this._tokenOf(accountId) : null
      c.connecting = this._connect(accountId, c, saved || c.token).finally(() => {
        c.connecting = null
      })
    }, delay)
    if (r.timer.unref) r.timer.unref()
    this._retries.set(accountId, r)
    return delay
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
    // a delay Discord asked for also holds back an explicit connect
    const until = this._holds.get(accountId)
    if (until > Date.now()) {
      if (!this.retryPending(accountId)) {
        c.token = token
        c.link = 'error'
        c.error = withRetry(verdictText({ kind: 'RATE_LIMITED', retryAfterMs: until - Date.now() }), this._scheduleRetry(accountId, c, until - Date.now()))
      }
      this._emitChange()
      return { ok: false, error: c.error, retrying: this.retryPending(accountId) }
    }
    this._holds.delete(accountId)
    // an explicit connect replaces a pending automatic retry
    const pending = this._retries.get(accountId)
    if (pending) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.timer = null
      pending.count = 0
    }
    c.connecting = this._connect(accountId, c, token).finally(() => {
      c.connecting = null
    })
    return c.connecting
  }

  // One login attempt on a brand-new client. Resolves with the ready client, or
  // rejects with an Error whose `.tokenInvalid` says Discord refused the token.
  async _attempt(token, c) {
    // Live client card (cordapi), same build as the REST side. resolveIdentify-
    // Properties never rejects: it falls back to the frozen set on its own.
    const properties = await resolveIdentifyProperties()
    if (c.dropped) throw new Error('aborted')
    const client = new Client({
      checkUpdate: false,
      ws: { capabilities: 161, properties }
    })
    let lastDiag = null
    let lastError = null
    const onDiag = (e) => {
      lastDiag = e && e.message ? e.message : String(e)
      if (e && typeof e === 'object') lastError = e
    }
    try {
      await new Promise((resolve, reject) => {
        // Offline or blocked, login() never rejects: the library retries on its
        // own. The deadline says why, from the last error it reported.
        const timeout = setTimeout(() => {
          const seen = lastError && classifyError(lastError)
          const err = new Error(lastDiag ? `timeout, ${lastDiag}` : 'Discord ne répond pas (timeout).')
          err.verdict = seen && isTransient(seen) ? seen : { kind: 'NETWORK', code: 'TIMEOUT' }
          reject(err)
        }, CONNECT_TIMEOUT_MS)
        c.abort = () => {
          clearTimeout(timeout)
          reject(new Error('aborted'))
        }
        client.on('error', onDiag)
        client.on('warn', onDiag)
        client.on('shardError', onDiag)
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          // Name the cause: only TOKEN_INVALID means the token is refused; a
          // Cloudflare 403, a 429 or a network cut are said as such.
          const verdict = classifyError(err)
          const invalid = verdict.kind === 'INVALID_CREDENTIAL'
          const raw = (err && err.message) || 'login échoué'
          const base = invalid ? 'Token invalide.' : verdict.kind === 'UNKNOWN' ? raw : verdictText(verdict)
          const e2 = new Error(lastDiag && !invalid && !base.includes(lastDiag) ? `${base}, ${lastDiag}` : base)
          e2.tokenInvalid = invalid
          e2.verdict = verdict
          reject(e2)
        })
      })
      return client
    } catch (err) {
      discard(client)
      throw err
    } finally {
      c.abort = null
    }
  }

  async _connect(accountId, c, token) {
    const corr = newCorr()
    c.link = 'connecting'
    c.error = null
    c.token = token
    this._emitChange()
    let client
    try {
      try {
        client = await this._attempt(token, c)
      } catch (err) {
        // Dead token: mint a fresh one from the account's web session and retry
        // once, silently. Connect once and it keeps itself alive, like a real
        // client. If no session (or it is gone too), say why it failed. Only a
        // refusal of the token goes there: a 429 or a 403 never re-logs in.
        if (!err || !err.tokenInvalid) throw err
        const { token: fresh, error, verdict } = await this._askRefresher(accountId)
        if (!fresh || fresh === token) {
          const later = !fresh && passingFailure(error, verdict)
          if (later) {
            const e3 = new Error(laterText(later))
            e3.verdict = later
            throw e3
          }
          const reason = fresh === token ? 'same-token' : error
          this._report(accountId, corr, 'revoked', token, err.verdict, { recoveryAction: 'session-refresh', recoveryResult: reason })
          const e2 = new Error(refreshFailText(reason))
          e2.tokenInvalid = true
          e2.verdict = err.verdict
          e2.reported = true
          throw e2
        }
        this._report(accountId, corr, 'fail', token, err.verdict, { recoveryAction: 'session-refresh', recoveryResult: 'ok' })
        c.token = fresh
        client = await this._attempt(fresh, c)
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
      this._holds.delete(accountId)
      c.link = 'online'
      c.tag = client.user ? client.user.tag : null
      c.error = null
      this._clearRetry(accountId)
      this._report(accountId, corr, 'ok', c.token, { kind: 'OK' }, { userId: client.user ? client.user.id : null })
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
      // A passing failure is retried later on its own, while someone needs it.
      const verdict = err && err.verdict
      let retry = 0
      if (verdict && isTransient(verdict) && c.users.size > 0) {
        retry = this._scheduleRetry(accountId, c, askedDelay(verdict))
        c.error = withRetry(msg, retry)
      }
      if (!(err && err.reported)) {
        this._report(accountId, corr, 'fail', c.token, verdict || classifyError(err), {
          recoveryAction: retry ? 'retry' : null,
          recoveryResult: retry ? `in ${retry} ms` : null,
          message: msg
        })
      }
      this._emitChange()
      return { ok: false, error: msg, retrying: retry > 0 }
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
    let heal = this._heals.get(accountId)
    if (!heal || now - heal.start > HEAL_WINDOW_MS) {
      heal = { start: now, count: 0 }
      this._heals.set(accountId, heal)
    }
    if (heal.count >= HEAL_MAX) {
      c.link = 'error'
      c.tag = null
      c.error = 'Token invalide (reconnexion auto suspendue, reconnecte-toi).'
      this._emitChange()
      return
    }
    heal.count++
    c.link = 'connecting'
    c.tag = null
    c.error = null
    this._emitChange()
    const corr = newCorr()
    const dead = c.token
    const { token: fresh, error, verdict } = await this._askRefresher(accountId)
    const cur = this.conns.get(accountId)
    if (!cur || cur !== c || c.users.size === 0) return
    // Same guard as _connect: the session handing back the token Discord just
    // killed is no fix, reconnecting with it would only loop.
    const later = !fresh && passingFailure(error, verdict)
    if (later) {
      c.link = 'error'
      const retry = this._scheduleRetry(accountId, c, askedDelay(later))
      c.error = withRetry(laterText(later), retry)
      this._report(accountId, corr, 'fail', dead, later, { operation: 'heal', recoveryAction: 'retry', recoveryResult: retry ? `in ${retry} ms` : error })
      this._emitChange()
      return
    }
    if (!fresh || fresh === dead) {
      const reason = fresh ? 'same-token' : error
      c.link = 'error'
      c.error = refreshFailText(reason)
      this._report(accountId, corr, 'revoked', dead, { kind: 'INVALID_CREDENTIAL', discordCode: null }, { operation: 'heal', recoveryAction: 'session-refresh', recoveryResult: reason })
      this._emitChange()
      return
    }
    this._report(accountId, corr, 'fail', dead, { kind: 'INVALID_CREDENTIAL', discordCode: null }, { operation: 'heal', recoveryAction: 'session-refresh', recoveryResult: 'ok' })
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

  /** The account was removed: drop its planned retry and its connection,
   *  whoever still holds it. */
  forget(accountId) {
    this._holds.delete(accountId)
    this._teardown(accountId)
  }

  _teardown(accountId) {
    this._clearRetry(accountId)
    const c = this.conns.get(accountId)
    if (!c) return
    // a login still under way is dropped too
    c.dropped = true
    if (c.abort) c.abort()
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