import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

function canManageBans(guild) {
  try {
    const me = guild.members && guild.members.me
    if (!me) return false
    return me.permissions.has('BanMembers') || me.permissions.has('Administrator')
  } catch {
    return false
  }
}

/**
 * Keeps ONE selfbot account connected, lists guilds where it can ban, and copies
 * every ban from a source guild to a target guild. Emits 'status','log','guilds',
 * 'progress'.
 */
class TransferBansDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this._cancel = false
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  listGuilds() {
    if (!this.isOnline()) return []
    const out = []
    try {
      for (const g of this.client.guilds.cache.values()) {
        out.push({ id: String(g.id), name: g.name, canBan: canManageBans(g) })
      }
    } catch {
      /* noop */
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    this.emit('guilds', out)
    return out
  }

  cancel() {
    this._cancel = true
  }

  async transfer(sourceId, targetId) {
    if (!this.isOnline()) return { ok: false, error: 'Connecte d’abord le compte' }
    if (!sourceId || !targetId || sourceId === targetId) return { ok: false, error: 'Choisis deux serveurs différents' }
    const source = this.client.guilds.cache.get(sourceId)
    const target = this.client.guilds.cache.get(targetId)
    if (!source || !target) return { ok: false, error: 'Serveur introuvable' }
    if (!canManageBans(target)) return { ok: false, error: 'Pas la permission de bannir sur la cible' }

    this._cancel = false
    let bans
    try {
      bans = await source.bans.fetch()
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      this.log('error', `lecture des bans source : ${msg}`)
      return { ok: false, error: msg }
    }

    const list = [...bans.values()]
    const total = list.length
    let done = 0
    let ok = 0
    let failed = 0
    this.emit('progress', { running: true, done, total, ok, failed, sourceId, targetId })
    this.log('love', `transfert de ${total} ban(s) : ${source.name} → ${target.name}`)

    for (const ban of list) {
      if (this._cancel) {
        this.log('warn', 'transfert annulé')
        break
      }
      const uid = ban.user ? ban.user.id : ban.id
      try {
        await target.bans.create(uid, { reason: `Transfer Bans depuis ${source.name}` })
        ok += 1
      } catch (err) {
        failed += 1
        const msg = err && err.message ? err.message : String(err)
        this.log('error', `${uid} : ${msg}`)
      }
      done += 1
      if (done % 5 === 0 || done === total) {
        this.emit('progress', { running: done < total && !this._cancel, done, total, ok, failed, sourceId, targetId })
      }
      // Gentle pacing to avoid hammering the ban endpoint.
      await new Promise((r) => setTimeout(r, 350))
    }

    this.emit('progress', { running: false, done, total, ok, failed, sourceId, targetId })
    this.log(failed ? 'warn' : 'ok', `terminé : ${ok} ban(s) copié(s), ${failed} échec(s)`)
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this._cancel = false
    this.client = client
    this.listGuilds()
  }

  dropClient() {
    this._cancel = true
    this.client = null
  }

  disconnect() {
    this._cancel = true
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

export default TransferBansDriver
