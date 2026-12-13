import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const DELETE_DELAY_MS = 900
const PAGE = 100

// Discord snowflake epoch.
const DISCORD_EPOCH = 1420070400000

function dateToSnowflake(dateStr, endOfDay) {
  if (!dateStr) return null
  const d = new Date(dateStr + (endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'))
  if (isNaN(d.getTime())) return null
  return BigInt(d.getTime() - DISCORD_EPOCH) << 22n
}

/**
 * Keeps ONE selfbot account connected and, on demand, deletes YOUR OWN messages
 * across a chosen scope. Emits 'status', 'log', 'progress', 'running'.
 */
class MsgWiperDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.running = false
    this.cancel = false
  }

  useClient(client) {
    this.dropClient()
    this.client = client
  }

  dropClient() {
    this.cancel = true
    this.client = null
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(config) {
    this.config = config
  }

  setEnabled() {}

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  progress(scanned, deleted, failed, channelsDone, channelsTotal) {
    this.emit('progress', { running: this.running, scanned, deleted, failed, channelsDone, channelsTotal })
  }

  async wait(ms) {
    await new Promise((r) => setTimeout(r, ms))
  }

  collectChannels() {
    const c = this.config || {}
    const whitelist = new Set((c.whitelist || []).map(String))
    const out = []
    if (c.scope === 'channel') {
      const ch = this.client.channels.cache.get(String(c.targetId))
      if (ch && typeof ch.messages?.fetch === 'function' && !whitelist.has(String(ch.id))) out.push(ch)
    } else if (c.scope === 'server') {
      const guild = this.client.guilds.cache.get(String(c.targetId))
      if (guild) {
        for (const ch of guild.channels.cache.values()) {
          const textish = ch.type === 'GUILD_TEXT' || ch.type === 'GUILD_NEWS' || ch.type === 'GUILD_VOICE'
          if (textish && typeof ch.messages?.fetch === 'function' && !whitelist.has(String(ch.id))) out.push(ch)
        }
      }
    } else if (c.scope === 'dms') {
      for (const ch of this.client.channels.cache.values()) {
        const isDm = ch.type === 'DM' || ch.type === 'GROUP_DM'
        if (isDm && typeof ch.messages?.fetch === 'function' && !whitelist.has(String(ch.id))) out.push(ch)
      }
    }
    return out
  }

  async run() {
    if (this.running) {
      this.log('warn', 'un nettoyage est déjà en cours.')
      return
    }
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    const c = this.config || {}
    if ((c.scope === 'channel' || c.scope === 'server') && !String(c.targetId || '').trim()) {
      this.log('error', c.scope === 'channel' ? 'indique un identifiant de salon.' : 'indique un identifiant de serveur.')
      return
    }

    const channels = this.collectChannels()
    if (!channels.length) {
      this.log('error', 'aucun salon ciblé (vérifie l’identifiant et ton accès).')
      return
    }

    const cap = Math.max(1, Number(c.maxDeletes) || 1)
    const minId = dateToSnowflake(c.afterDate, false)
    const maxId = dateToSnowflake(c.beforeDate, true)
    const selfId = this.client.user.id

    this.running = true
    this.cancel = false
    this.emit('running', true)
    this.log('info', `cible : ${channels.length} salon(s), max ${cap} suppression(s).`)

    let scanned = 0
    let deleted = 0
    let failed = 0
    let channelsDone = 0
    this.progress(0, 0, 0, 0, channels.length)

    try {
      for (const channel of channels) {
        if (this.cancel || deleted >= cap) break
        let before
        const perChannelScanCap = 5000
        let perChannelScanned = 0
        while (!this.cancel && deleted < cap && perChannelScanned < perChannelScanCap) {
          let batch
          try {
            batch = await channel.messages.fetch({ limit: PAGE, ...(before ? { before } : {}) })
          } catch {
            break
          }
          if (!batch || batch.size === 0) break
          const arr = [...batch.values()]
          before = arr[arr.length - 1].id
          for (const msg of arr) {
            if (this.cancel || deleted >= cap) break
            perChannelScanned += 1
            scanned += 1
            if (!msg.author || msg.author.id !== selfId) continue
            const idBig = BigInt(msg.id)
            if (minId !== null && idBig < minId) continue
            if (maxId !== null && idBig > maxId) continue
            try {
              await msg.delete()
              deleted += 1
              if (deleted % 5 === 0) this.progress(scanned, deleted, failed, channelsDone, channels.length)
              await this.wait(DELETE_DELAY_MS)
            } catch (err) {
              failed += 1
              const m = err && err.message ? err.message : String(err)
              if (/rate/i.test(m)) await this.wait(3000)
              this.log('warn', `suppression échouée : ${m}`)
            }
          }
          // If the oldest in batch is already older than afterDate, stop this channel.
          if (minId !== null && BigInt(before) < minId) break
        }
        channelsDone += 1
        this.progress(scanned, deleted, failed, channelsDone, channels.length)
      }
    } catch (err) {
      this.log('error', `nettoyage : ${err && err.message ? err.message : err}`)
    }

    this.running = false
    this.emit('running', false)
    this.progress(scanned, deleted, failed, channelsDone, channels.length)
    const stopped = this.cancel ? ' (arrêté)' : ''
    this.log('done', `terminé${stopped} : ${deleted} message(s) supprimé(s)${failed ? `, ${failed} échec(s)` : ''}.`)
    this.cancel = false
  }

  stop() {
    if (this.running) {
      this.cancel = true
      this.log('info', 'arrêt demandé...')
    }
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
    this.cancel = true
    this.running = false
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

export default MsgWiperDriver
