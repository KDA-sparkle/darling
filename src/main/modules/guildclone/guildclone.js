import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const GAP = 400

/**
 * Keeps ONE selfbot account connected and clones a server's structure (roles,
 * categories, channels, overwrites) into a target server you own. Emits:
 * 'status', 'log', 'running'.
 */
class GuildCloneDriver extends EventEmitter {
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

  listGuilds() {
    if (!this.isOnline()) return []
    try {
      const myId = this.client.user.id
      return [...this.client.guilds.cache.values()].map((g) => ({
        id: String(g.id),
        name: g.name,
        owner: String(g.ownerId) === String(myId)
      }))
    } catch {
      return []
    }
  }

  async wait(ms) {
    await new Promise((r) => setTimeout(r, ms))
  }

  buildOverwrites(srcChannel, sourceGuild, targetGuild, roleMap) {
    const out = []
    if (!this.config.clonePerms) return out
    try {
      for (const ow of srcChannel.permissionOverwrites.cache.values()) {
        const isEveryone = String(ow.id) === String(sourceGuild.id)
        let targetId = null
        if (isEveryone) targetId = targetGuild.id
        else if (roleMap.has(String(ow.id))) targetId = roleMap.get(String(ow.id))
        if (!targetId) continue
        out.push({ id: targetId, type: ow.type, allow: ow.allow.bitfield, deny: ow.deny.bitfield })
      }
    } catch {
      /* noop */
    }
    return out
  }

  async run() {
    if (this.running) {
      this.log('warn', 'un clone est déjà en cours.')
      return
    }
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    const c = this.config || {}
    const srcId = String(c.sourceId || '').trim()
    const tgtId = String(c.targetId || '').trim()
    if (!srcId || !tgtId) {
      this.log('error', 'indique un serveur source ET un serveur cible.')
      return
    }
    if (srcId === tgtId) {
      this.log('error', 'la source et la cible doivent être différentes.')
      return
    }
    const source = this.client.guilds.cache.get(srcId)
    const target = this.client.guilds.cache.get(tgtId)
    if (!source) {
      this.log('error', 'serveur source introuvable (es-tu membre ?).')
      return
    }
    if (!target) {
      this.log('error', 'serveur cible introuvable (es-tu membre ?).')
      return
    }
    if (String(target.ownerId) !== String(this.client.user.id)) {
      this.log('error', 'tu dois être PROPRIÉTAIRE du serveur cible (il sera vidé puis reconstruit).')
      return
    }

    this.running = true
    this.cancel = false
    this.emit('running', true)
    this.log('info', `source : ${source.name} → cible : ${target.name}`)

    try {
      // Server name + icon
      if (c.cloneServerInfo) {
        try {
          await target.edit({ name: source.name })
          this.log('ok', `nom du serveur : ${source.name}`)
          if (source.icon) {
            try {
              const url = source.iconURL({ size: 256 })
              if (url) {
                const buf = Buffer.from(await (await fetch(url)).arrayBuffer())
                await target.setIcon(buf)
                this.log('ok', 'icône copiée.')
              }
            } catch (e) {
              this.log('warn', `icône non copiée : ${e && e.message ? e.message : e}`)
            }
          }
        } catch (e) {
          this.log('warn', `infos serveur : ${e && e.message ? e.message : e}`)
        }
      }
      if (this.cancel) return this.finish(true)

      // Wipe target roles (non-managed, non-default)
      this.log('info', 'suppression des rôles existants de la cible...')
      for (const role of [...target.roles.cache.values()]) {
        if (this.cancel) return this.finish(true)
        if (role.id === target.id || role.managed) continue
        try {
          await role.delete()
          await this.wait(GAP)
        } catch {
          /* likely @everyone or too high */
        }
      }

      // Clone roles bottom-up
      this.log('info', 'clonage des rôles...')
      const roleMap = new Map()
      const sortedRoles = [...source.roles.cache.values()].filter((r) => r.id !== source.id).sort((a, b) => a.position - b.position)
      for (const role of sortedRoles) {
        if (this.cancel) return this.finish(true)
        try {
          const created = await target.roles.create({
            name: role.name,
            permissions: role.permissions,
            color: role.color,
            hoist: role.hoist,
            mentionable: role.mentionable
          })
          roleMap.set(String(role.id), created.id)
          this.log('ok', `rôle : ${role.name}`)
          await this.wait(GAP)
        } catch (e) {
          this.log('error', `rôle "${role.name}" échoué : ${e && e.message ? e.message : e}`)
        }
      }
      if (this.cancel) return this.finish(true)

      // Wipe target channels
      this.log('info', 'suppression des salons existants de la cible...')
      for (const ch of [...target.channels.cache.values()]) {
        if (this.cancel) return this.finish(true)
        try {
          await ch.delete()
          await this.wait(300)
        } catch {
          /* noop */
        }
      }

      // Clone categories
      this.log('info', 'clonage des catégories...')
      const catMap = new Map()
      const categories = [...source.channels.cache.values()].filter((ch) => ch.type === 'GUILD_CATEGORY').sort((a, b) => a.position - b.position)
      for (const cat of categories) {
        if (this.cancel) return this.finish(true)
        try {
          const created = await target.channels.create(cat.name, {
            type: 'GUILD_CATEGORY',
            permissionOverwrites: this.buildOverwrites(cat, source, target, roleMap)
          })
          catMap.set(String(cat.id), created.id)
          this.log('ok', `catégorie : ${cat.name}`)
          await this.wait(GAP)
        } catch (e) {
          this.log('error', `catégorie "${cat.name}" échouée : ${e && e.message ? e.message : e}`)
        }
      }
      if (this.cancel) return this.finish(true)

      // Clone text + voice channels
      this.log('info', 'clonage des salons...')
      const channels = [...source.channels.cache.values()]
        .filter((ch) => ch.type === 'GUILD_TEXT' || ch.type === 'GUILD_VOICE' || ch.type === 'GUILD_NEWS')
        .sort((a, b) => a.position - b.position)
      for (const ch of channels) {
        if (this.cancel) return this.finish(true)
        const parent = ch.parentId ? catMap.get(String(ch.parentId)) : undefined
        const overwrites = this.buildOverwrites(ch, source, target, roleMap)
        try {
          if (ch.type === 'GUILD_VOICE') {
            await target.channels.create(ch.name, {
              type: 'GUILD_VOICE',
              parent,
              bitrate: Math.min(ch.bitrate || 64000, target.maximumBitrate || 96000),
              userLimit: ch.userLimit || 0,
              permissionOverwrites: overwrites
            })
          } else {
            await target.channels.create(ch.name, {
              type: 'GUILD_TEXT',
              parent,
              topic: ch.topic || undefined,
              nsfw: !!ch.nsfw,
              rateLimitPerUser: ch.rateLimitPerUser || 0,
              permissionOverwrites: overwrites
            })
          }
          this.log('ok', `salon : ${ch.name}`)
          await this.wait(GAP)
        } catch (e) {
          this.log('error', `salon "${ch.name}" échoué : ${e && e.message ? e.message : e}`)
        }
      }

      this.finish(false)
    } catch (err) {
      this.log('error', `clone : ${err && err.message ? err.message : err}`)
      this.finish(false)
    }
  }

  finish(cancelled) {
    this.running = false
    this.cancel = false
    this.emit('running', false)
    this.log('done', cancelled ? 'clone arrêté.' : 'clone terminé.')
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

export default GuildCloneDriver
