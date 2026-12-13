import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

const TIER = { NONE: 0, TIER_1: 1, TIER_2: 2, TIER_3: 3 }
const VERIF = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3, VERY_HIGH: 4 }

function tierNum(v) {
  if (typeof v === 'number') return v
  return TIER[v] ?? 0
}
function verifNum(v) {
  if (typeof v === 'number') return v
  return VERIF[v] ?? 0
}

/** Count a guild's channels by kind (discord.js-selfbot-v13 string types). */
function countChannels(guild) {
  const c = { text: 0, voice: 0, category: 0, announcement: 0, forum: 0, stage: 0, other: 0 }
  try {
    for (const ch of guild.channels.cache.values()) {
      switch (ch.type) {
        case 'GUILD_TEXT':
          c.text += 1
          break
        case 'GUILD_VOICE':
          c.voice += 1
          break
        case 'GUILD_CATEGORY':
          c.category += 1
          break
        case 'GUILD_NEWS':
          c.announcement += 1
          break
        case 'GUILD_FORUM':
          c.forum += 1
          break
        case 'GUILD_STAGE_VOICE':
          c.stage += 1
          break
        default:
          c.other += 1
      }
    }
  } catch {
    /* noop */
  }
  return c
}

/**
 * Keeps ONE selfbot account connected and, on demand, takes a read-only
 * analytics snapshot of a chosen server. Emits 'status','log','guilds','report'.
 */
class ServerAnalyticsDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = { selectedGuildId: '' }
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  setConfig(patch) {
    this.config = { ...this.config, ...(patch || {}) }
  }

  listGuilds() {
    if (!this.isOnline()) return []
    const out = []
    try {
      for (const g of this.client.guilds.cache.values()) out.push({ id: String(g.id), name: g.name })
    } catch {
      /* noop */
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    this.emit('guilds', out)
    return out
  }

  /** Take the snapshot of one server; returns the report or null. */
  async analyze(guildId) {
    const id = String(guildId || '').trim()
    if (!this.isOnline()) {
      this.log('error', 'Connecte d’abord le compte')
      return null
    }
    const guild = this.client.guilds.cache.get(id)
    if (!guild) {
      this.log('error', 'Serveur introuvable dans ce compte')
      return null
    }
    let ownerTag = null
    try {
      const owner = await guild.fetchOwner()
      ownerTag = owner && owner.user ? owner.user.tag : null
    } catch {
      /* owner not reachable */
    }
    let iconUrl = null
    try {
      iconUrl = typeof guild.iconURL === 'function' ? guild.iconURL({ format: 'png', size: 128 }) : null
    } catch {
      /* noop */
    }
    const channels = countChannels(guild)
    const channelTotal = channels.text + channels.voice + channels.category + channels.announcement + channels.forum + channels.stage + channels.other
    const report = {
      guildId: String(guild.id),
      guildName: guild.name || id,
      iconUrl: iconUrl || null,
      ownerTag,
      memberCount: Number(guild.memberCount) || 0,
      createdAt: Number(guild.createdTimestamp) || 0,
      premiumTier: tierNum(guild.premiumTier),
      boosts: Number(guild.premiumSubscriptionCount) || 0,
      roles: guild.roles && guild.roles.cache ? guild.roles.cache.size : 0,
      emojis: guild.emojis && guild.emojis.cache ? guild.emojis.cache.size : 0,
      stickers: guild.stickers && guild.stickers.cache ? guild.stickers.cache.size : 0,
      verificationLevel: verifNum(guild.verificationLevel),
      channels,
      channelTotal,
      at: Date.now()
    }
    this.emit('report', report)
    this.log('ok', `analyse de ${report.guildName} : ${report.memberCount} membres, ${channelTotal} salons`)
    return report
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
  }

  dropClient() {
    this.client = null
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
      this.listGuilds()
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
    // Only used by the standalone connect() path; the hub detaches via
    // dropClient and never calls this on the shared client.
    if (this.client && typeof this.client.destroy === 'function') {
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

export default ServerAnalyticsDriver
