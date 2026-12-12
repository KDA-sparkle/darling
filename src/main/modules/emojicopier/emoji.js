import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected, lists the servers it is in, and copies
 * custom emojis from a source server to a target server where you can manage
 * expressions. Emits 'status', 'log', 'guilds', 'progress'.
 */
class EmojiCopierDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.cancelRequested = false
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  canManage(guild) {
    try {
      const me = guild.members ? guild.members.me : null
      if (!me || !me.permissions) return false
      return (
        me.permissions.has('MANAGE_EMOJIS_AND_STICKERS') ||
        me.permissions.has('MANAGE_GUILD_EXPRESSIONS') ||
        me.permissions.has('ADMINISTRATOR')
      )
    } catch {
      return false
    }
  }

  guilds() {
    if (!this.client || !this.client.guilds) return []
    const out = []
    for (const g of this.client.guilds.cache.values()) {
      out.push({
        id: g.id,
        name: g.name,
        emojiCount: g.emojis ? g.emojis.cache.size : 0,
        canManage: this.canManage(g)
      })
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    return out
  }

  emitGuilds() {
    this.emit('guilds', this.guilds())
  }

  cancel() {
    this.cancelRequested = true
  }

  sleep(ms) {
    return new Promise((r) => setTimeout(r, ms))
  }

  async copy(sourceId, targetId, mode) {
    if (!this.isOnline()) return { ok: false, error: 'Compte non connecté' }
    const source = this.client.guilds.cache.get(sourceId)
    const target = this.client.guilds.cache.get(targetId)
    if (!source) return { ok: false, error: 'Serveur source introuvable' }
    if (!target) return { ok: false, error: 'Serveur cible introuvable' }
    if (!this.canManage(target)) return { ok: false, error: 'Pas la permission de gérer les emojis du serveur cible' }

    let list = [...source.emojis.cache.values()]
    if (mode === 'static') list = list.filter((e) => !e.animated)
    else if (mode === 'animated') list = list.filter((e) => e.animated)
    if (!list.length) return { ok: false, error: 'Aucun emoji à copier (selon le filtre)' }

    this.cancelRequested = false
    const progress = { done: 0, total: list.length, copied: 0, skipped: 0, failed: 0 }
    this.emit('progress', { ...progress })
    this.log('love', `copie de ${list.length} emoji(s) vers ${target.name} ♥`)

    const existing = new Set([...target.emojis.cache.values()].map((e) => e.name))

    for (const emoji of list) {
      if (this.cancelRequested) {
        this.log('warn', 'copie annulée')
        break
      }
      if (existing.has(emoji.name)) {
        progress.skipped += 1
        progress.done += 1
        this.emit('progress', { ...progress })
        continue
      }
      try {
        await target.emojis.create({ attachment: emoji.url, name: emoji.name })
        progress.copied += 1
        existing.add(emoji.name)
        this.log('ok', `:${emoji.name}: copié`)
      } catch (err) {
        progress.failed += 1
        const msg = err && err.message ? err.message : String(err)
        this.log('error', `:${emoji.name}: ${msg}`)
        if (/slow down|rate limit/i.test(msg)) await this.sleep(3000)
      }
      progress.done += 1
      this.emit('progress', { ...progress })
      await this.sleep(1200)
    }

    this.emitGuilds()
    this.log('love', `terminé : ${progress.copied} copié(s), ${progress.skipped} ignoré(s), ${progress.failed} échec(s)`)
    return { ok: true }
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
      this.emitGuilds()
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.cancelRequested = false
    this.client = client
    this.emitGuilds()
  }

  dropClient() {
    this.cancelRequested = true
    this.client = null
  }

  disconnect() {
    this.cancelRequested = true
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.emit('status', { link: 'offline', tag: null, error: null })
    this.emit('guilds', [])
  }
}

export default EmojiCopierDriver
