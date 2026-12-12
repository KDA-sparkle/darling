import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Keeps ONE selfbot account connected and can bulk-clean the account itself:
 * remove all friends, leave all servers, leave all group DMs, delete own recent
 * messages. DESTRUCTIVE. Emits 'status', 'progress' { task, ... }, 'log'.
 */
class CleanerDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.stopFlags = { friends: false, servers: false, groups: false, messages: false }
    this.active = new Set()
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  progress(task, running, done, failed, total, note) {
    this.emit('progress', { task, running, done, failed, total, note })
  }

  stop(task) {
    if (task in this.stopFlags) this.stopFlags[task] = true
  }

  async run(task) {
    if (!this.isOnline()) {
      this.log('warn', 'connecte d’abord le compte')
      return
    }
    if (this.active.has(task)) return
    this.active.add(task)
    this.stopFlags[task] = false
    try {
      if (task === 'friends') await this.runFriends()
      else if (task === 'servers') await this.runServers()
      else if (task === 'groups') await this.runGroups()
      else if (task === 'messages') await this.runMessages()
    } catch (err) {
      this.log('error', `${task} : ${err && err.message ? err.message : err}`)
    } finally {
      this.active.delete(task)
    }
  }

  async runFriends() {
    const ids = [...this.client.relationships.friendCache.keys()]
    const total = ids.length
    let done = 0
    let failed = 0
    this.progress('friends', true, 0, 0, total, 'amis')
    for (const id of ids) {
      if (this.stopFlags.friends) break
      try {
        await this.client.relationships.deleteRelationship(id)
        done += 1
      } catch {
        failed += 1
      }
      this.progress('friends', true, done, failed, total, '')
      await sleep(400)
    }
    this.progress('friends', false, done, failed, total, 'terminé')
    this.log('ok', `amis retirés : ${done} (échecs ${failed})`)
  }

  async runServers() {
    const guilds = [...this.client.guilds.cache.values()]
    const total = guilds.length
    let done = 0
    let failed = 0
    this.progress('servers', true, 0, 0, total, 'serveurs')
    for (const g of guilds) {
      if (this.stopFlags.servers) break
      try {
        await g.leave()
        done += 1
      } catch {
        failed += 1
      }
      this.progress('servers', true, done, failed, total, g.name || '')
      await sleep(600)
    }
    this.progress('servers', false, done, failed, total, 'terminé')
    this.log('ok', `serveurs quittés : ${done} (échecs ${failed})`)
  }

  async runGroups() {
    const groups = [...this.client.channels.cache.values()].filter(
      (c) => String(c.type).toUpperCase() === 'GROUP_DM'
    )
    const total = groups.length
    let done = 0
    let failed = 0
    this.progress('groups', true, 0, 0, total, 'groupes')
    for (const ch of groups) {
      if (this.stopFlags.groups) break
      try {
        await ch.delete()
        done += 1
      } catch {
        failed += 1
      }
      this.progress('groups', true, done, failed, total, '')
      await sleep(500)
    }
    this.progress('groups', false, done, failed, total, 'terminé')
    this.log('ok', `groupes quittés : ${done} (échecs ${failed})`)
  }

  async runMessages() {
    const me = this.client.user.id
    const channels = []
    for (const c of this.client.channels.cache.values()) {
      const t = String(c.type).toUpperCase()
      if (t === 'DM' || t === 'GROUP_DM' || t === 'GUILD_TEXT') channels.push(c)
    }
    for (const g of this.client.guilds.cache.values()) {
      for (const c of g.channels.cache.values()) {
        if (String(c.type).toUpperCase() === 'GUILD_TEXT' && typeof c.messages?.fetch === 'function') {
          if (!channels.includes(c)) channels.push(c)
        }
      }
    }
    let done = 0
    let failed = 0
    this.progress('messages', true, 0, 0, 0, `${channels.length} salons`)
    for (const ch of channels) {
      if (this.stopFlags.messages) break
      try {
        const batch = await ch.messages.fetch({ limit: 100 }).catch(() => null)
        if (!batch) continue
        for (const m of batch.values()) {
          if (this.stopFlags.messages) break
          if (!m.author || m.author.id !== me) continue
          try {
            await m.delete()
            done += 1
          } catch {
            failed += 1
          }
          this.progress('messages', true, done, failed, 0, ch.name || 'DM')
          await sleep(350)
        }
      } catch {
        failed += 1
      }
    }
    this.progress('messages', false, done, failed, 0, 'terminé')
    this.log('ok', `messages supprimés : ${done} (échecs ${failed})`)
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

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.stopFlags = { friends: false, servers: false, groups: false, messages: false }
    this.client = client
  }

  dropClient() {
    this.stopFlags = { friends: true, servers: true, groups: true, messages: true }
    this.client = null
  }

  disconnect() {
    for (const k of Object.keys(this.stopFlags)) this.stopFlags[k] = true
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

export default CleanerDriver
