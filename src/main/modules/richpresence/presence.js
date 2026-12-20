import { EventEmitter } from 'node:events'
import { Client, RichPresence } from 'discord.js-selfbot-v13'

// A large account can need well over 30s to reach 'ready'.
const CONNECT_TIMEOUT_MS = 75000
// A Discord application id is a 17 to 19 digit snowflake.
const APP_ID_RE = /^[0-9]{17,19}$/
// When the app (this process) started, for the "since the app launched" timer.
const APP_LAUNCH_MS = Date.now()

function isValidUrl(s) {
  if (typeof s !== 'string' || !s) return false
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

// Discord cdn/media urls are turned into mp: ids by the library directly, so
// only other hosts (imgur, pinimg, ...) need the external-assets proxy.
function needsProxy(s) {
  return isValidUrl(s) && !/(cdn\.discordapp\.com|media\.discordapp\.net)/i.test(s)
}

/**
 * Keeps ONE selfbot account connected and shows a custom activity on it.
 * Only touches presence (setPresence), never the account's profile fields.
 * When the config has a valid applicationId it builds a full Rich Presence
 * (images, buttons, timer, party); otherwise a simple activity.
 * Emits: 'status' { link, tag, error }, 'log' { level, text, at }.
 */
class PresenceDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.id = null
    this.config = null
    this._ready = null
    // When this account's gateway came up, for the "since connection" timer.
    this._connectedAt = null
  }

  attach() {
    this.detach()
    if (!this.client) return
    // Re-apply the presence whenever the gateway resumes, so it survives drops.
    this._ready = () => void this.apply(this.config)
    this.client.on('ready', this._ready)
  }

  detach() {
    if (this.client && this._ready) this.client.off('ready', this._ready)
    this._ready = null
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this._connectedAt = Date.now()
    this.attach()
    if (this.config) void this.apply(this.config)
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

  // Keep the latest config without touching Discord, so that when the shared
  // client is handed in (useClient), we have something to apply right away.
  setConfig(config) {
    this.config = config
  }

  hasRich(config) {
    return !!(config && APP_ID_RE.test(config.applicationId || ''))
  }

  /** Resolve the effective { start, end } timestamps (epoch ms) from the config's
   *  timer mode, so the card can show "since connection", a clock, etc. */
  computeTimer(config) {
    const mode = config.timerMode || (config.timerStart || config.timerEnd ? 'custom' : 'off')
    const now = Date.now()
    switch (mode) {
      case 'connection':
        return { start: this._connectedAt || now, end: null }
      case 'presence':
        return { start: now, end: null }
      case 'app':
        return { start: APP_LAUNCH_MS, end: null }
      case 'localtime': {
        // Elapsed-since-midnight reads as the local wall-clock time on the card.
        const d = new Date()
        d.setHours(0, 0, 0, 0)
        return { start: d.getTime(), end: null }
      }
      case 'custom':
        return { start: Number(config.timerStart) || null, end: Number(config.timerEnd) || null }
      default:
        return { start: null, end: null }
    }
  }

  /** Build a simple activity object (no app id needed). */
  simpleActivity(config) {
    if (!config || !config.name) return null
    const activity = { name: config.name, type: config.type || 'PLAYING' }
    if (config.type === 'STREAMING' && config.url) activity.url = config.url
    if (config.details) activity.details = config.details
    if (config.state) activity.state = config.state
    const { start, end } = this.computeTimer(config)
    if (start) activity.timestamps = end ? { start, end } : { start }
    return activity
  }

  /** Resolve external image urls to mp:external ids (needs the app id). */
  async resolveImages(client, config) {
    const queue = []
    const largeExt = needsProxy(config.largeImage)
    const smallExt = needsProxy(config.smallImage)
    if (largeExt) queue.push(config.largeImage)
    if (smallExt) queue.push(config.smallImage)

    let resolved = []
    if (queue.length) {
      try {
        resolved = await RichPresence.getExternal(client, config.applicationId, ...queue)
      } catch (err) {
        this.log('warn', `images externes non résolues : ${err && err.message ? err.message : err}`)
        resolved = []
      }
    }
    let i = 0
    const large = largeExt
      ? resolved[i++]?.external_asset_path || null
      : config.largeImage || null
    const small = smallExt
      ? resolved[i++]?.external_asset_path || null
      : config.smallImage || null
    return { large, small }
  }

  /** Build a full RichPresence instance from the config. */
  async buildRich(client, config) {
    const rp = new RichPresence(client)
      .setApplicationId(config.applicationId)
      .setType(config.type || 'PLAYING')
      .setName(config.name || 'Darling')

    if (config.type === 'STREAMING' && isValidUrl(config.url)) rp.setURL(config.url)
    if (config.details) rp.setDetails(config.details)
    if (config.state) rp.setState(config.state)

    const { large, small } = await this.resolveImages(client, config)
    if (large) rp.setAssetsLargeImage(large)
    if (config.largeText) rp.setAssetsLargeText(config.largeText)
    if (small) rp.setAssetsSmallImage(small)
    if (config.smallText) rp.setAssetsSmallText(config.smallText)

    const timer = this.computeTimer(config)
    if (timer.start) rp.setStartTimestamp(timer.start)
    if (timer.end) rp.setEndTimestamp(timer.end)

    const cur = Number(config.partyCurrent) || 0
    const max = Number(config.partyMax) || 0
    if (cur > 0 && max > 0) rp.setParty({ current: cur, max: Math.max(max, cur) })

    const buttons = []
    if (config.button1Text && isValidUrl(config.button1Url)) {
      buttons.push({ name: config.button1Text, url: config.button1Url })
    }
    if (config.button2Text && isValidUrl(config.button2Url)) {
      buttons.push({ name: config.button2Text, url: config.button2Url })
    }
    if (buttons.length) rp.setButtons(...buttons)

    return rp
  }

  /** `quiet` skips the success log (used by the dynamic-values refresh). */
  async apply(config, quiet) {
    this.config = config
    if (!this.isOnline()) return
    const status = ['online', 'idle', 'dnd', 'invisible'].includes(config.status)
      ? config.status
      : 'online'
    try {
      let activities = []
      if (this.hasRich(config)) {
        activities = [await this.buildRich(this.client, config)]
      } else {
        const a = this.simpleActivity(config)
        if (a) activities = [a]
      }
      await this.client.user.setPresence({ status, activities })
      if (!quiet) this.log(
        'ok',
        `présence appliquée : ${config.type} « ${config.name} »${this.hasRich(config) ? ' (riche)' : ''}`
      )
    } catch (err) {
      this.log('warn', `présence échouée : ${err && err.message ? err.message : err}`)
    }
  }

  async connect(id, token, config) {
    this.disconnect()
    this.id = id
    this.config = config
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
          () =>
            reject(
              new Error(
                lastDiag
                  ? `timeout, ${lastDiag}`
                  : 'Discord ne répond pas (timeout). Token expiré, captcha, ou réseau bloqué ?'
              )
            ),
          CONNECT_TIMEOUT_MS
        )
        client.on('error', onDiag)
        client.on('warn', onDiag)
        client.on('shardError', onDiag)
        if (client.ws && typeof client.ws.on === 'function') {
          client.ws.on('close', (code) => {
            lastDiag = `gateway fermée (code ${code})`
          })
        }
        client.once('ready', () => {
          clearTimeout(timeout)
          resolve()
        })
        client.login(token).catch((err) => {
          clearTimeout(timeout)
          const base =
            err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })

      const tag = client.user ? client.user.tag : null
      this._connectedAt = Date.now()
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)

      this.attach()
      await this.apply(config)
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

export default PresenceDriver
