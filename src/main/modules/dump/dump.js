import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000
const FETCH_DELAY_MS = 350
const PAGE = 100

function fixName(name) {
  return String(name || 'export')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'export'
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Keeps ONE selfbot account connected and, on demand, exports the message
 * history of a channel / DM / group to local .txt (and optional .html) files.
 * Reads only; writes to disk. Emits: 'status', 'log', 'progress'.
 */
class DumpDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.config = null
    this.outDir = null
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

  setOutDir(dir) {
    this.outDir = dir
  }

  setEnabled() {}

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  progress(fetched, lastPath) {
    this.emit('progress', { running: this.running, fetched, lastPath: lastPath || null })
  }

  async wait(ms) {
    await new Promise((r) => setTimeout(r, ms))
  }

  channelLabel(channel) {
    if (channel.name) return channel.name
    if (channel.recipient && channel.recipient.username) return `DM-${channel.recipient.username}`
    if (channel.recipients && channel.recipients.size) return `Group-${[...channel.recipients.values()].map((u) => u.username).join('-')}`
    return `channel-${channel.id}`
  }

  formatText(msg) {
    const lines = []
    const when = msg.createdAt ? msg.createdAt.toISOString() : ''
    const author = msg.author ? `${msg.author.tag} (${msg.author.id})` : 'inconnu'
    lines.push(`[${when}] ${author}`)
    if (msg.reference && msg.reference.messageId) lines.push(`  ↪ réponse à ${msg.reference.messageId}`)
    if (msg.content) lines.push(msg.content)
    for (const e of msg.embeds || []) {
      const t = [e.title, e.description].filter(Boolean).join(' · ')
      if (t) lines.push(`  [embed] ${t}`)
    }
    if (this.config.attachments) {
      for (const a of msg.attachments ? msg.attachments.values() : []) {
        lines.push(`  [fichier] ${a.name}: ${a.url}`)
      }
    }
    if (msg.reactions && msg.reactions.cache && msg.reactions.cache.size) {
      const r = [...msg.reactions.cache.values()].map((x) => `${x.emoji.name || x.emoji.id}(${x.count})`).join(' ')
      lines.push(`  réactions: ${r}`)
    }
    return lines.join('\n') + '\n' + '-'.repeat(50) + '\n'
  }

  formatHtml(msg) {
    const when = msg.createdAt ? msg.createdAt.toISOString() : ''
    const author = msg.author ? esc(msg.author.tag) : 'inconnu'
    const avatar = msg.author && typeof msg.author.displayAvatarURL === 'function' ? msg.author.displayAvatarURL() : ''
    const parts = []
    parts.push('<div class="m">')
    if (avatar) parts.push(`<img class="av" src="${esc(avatar)}" alt="">`)
    parts.push('<div class="b">')
    parts.push(`<div class="h"><b>${author}</b> <span>${esc(when)}</span></div>`)
    if (msg.content) parts.push(`<div class="c">${esc(msg.content).replace(/\n/g, '<br>')}</div>`)
    for (const e of msg.embeds || []) {
      const t = [e.title, e.description].filter(Boolean).join(' · ')
      if (t) parts.push(`<div class="e">${esc(t)}</div>`)
    }
    if (this.config.attachments) {
      for (const a of msg.attachments ? msg.attachments.values() : []) {
        const url = esc(a.url)
        const ct = String(a.contentType || '')
        if (ct.startsWith('image/')) parts.push(`<div class="at"><a href="${url}" target="_blank"><img src="${url}" style="max-width:420px;border-radius:6px"></a></div>`)
        else parts.push(`<div class="at"><a href="${url}" target="_blank">${esc(a.name)}</a></div>`)
      }
    }
    parts.push('</div></div>')
    return parts.join('')
  }

  htmlDoc(title, body) {
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${esc(title)}</title><style>
body{background:#1b1d21;color:#e7e7ea;font-family:'Segoe UI',system-ui,sans-serif;margin:0;padding:24px;line-height:1.5}
.wrap{max-width:860px;margin:0 auto}
h1{font-size:20px;margin:0 0 18px}
.m{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid #2a2d33}
.av{width:40px;height:40px;border-radius:50%;flex:0 0 auto}
.b{min-width:0}
.h{font-size:13px;color:#aeb2bb}.h b{color:#fff;margin-right:6px}
.c{margin-top:3px;white-space:pre-wrap;word-break:break-word}
.e{margin-top:5px;padding:8px 10px;border-left:3px solid #5865f2;background:#232630;border-radius:4px;font-size:14px}
.at{margin-top:6px}.at a{color:#79b8ff}
</style></head><body><div class="wrap"><h1>${esc(title)}</h1>${body}</div></body></html>`
  }

  async run() {
    if (this.running) {
      this.log('warn', 'un export est déjà en cours.')
      return
    }
    if (!this.isOnline()) {
      this.log('error', 'pas connecté.')
      return
    }
    if (!this.outDir) {
      this.log('error', 'dossier de sortie introuvable.')
      return
    }
    const c = this.config || {}
    const channelId = String(c.channelId || '').trim()
    if (!channelId) {
      this.log('error', 'indique un identifiant de salon, DM ou groupe.')
      return
    }
    const limit = Math.max(0, Number(c.limit) || 0)

    let channel
    try {
      channel = this.client.channels.cache.get(channelId) || (await this.client.channels.fetch(channelId))
    } catch {
      channel = null
    }
    if (!channel || typeof channel.messages?.fetch !== 'function') {
      this.log('error', 'salon introuvable ou inaccessible.')
      return
    }

    this.running = true
    this.cancel = false
    this.emit('running', true)

    const collected = []
    let before
    this.log('info', limit ? `récupération (max ${limit})...` : 'récupération de tout l’historique...')
    this.progress(0, null)

    try {
      while (!this.cancel) {
        const batch = await channel.messages.fetch({ limit: PAGE, ...(before ? { before } : {}) })
        if (!batch || batch.size === 0) break
        const arr = [...batch.values()]
        before = arr[arr.length - 1].id
        for (const msg of arr) {
          collected.push(msg)
          if (limit && collected.length >= limit) break
        }
        this.progress(collected.length, null)
        if (limit && collected.length >= limit) break
        await this.wait(FETCH_DELAY_MS)
      }
    } catch (err) {
      this.log('error', `récupération : ${err && err.message ? err.message : err}`)
    }

    // Oldest first.
    collected.reverse()

    try {
      const guildName = channel.guild ? channel.guild.name : 'Messages privés'
      const label = this.channelLabel(channel)
      const folder = join(this.outDir, fixName(guildName))
      if (!existsSync(folder)) mkdirSync(folder, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const base = `${fixName(label)} (${channel.id}) ${stamp}`

      const txtPath = join(folder, `${base}.txt`)
      const header = `Export : ${label}\nServeur : ${guildName}\nSalon ID : ${channel.id}\nMessages : ${collected.length}\nDate : ${new Date().toISOString()}\n${'='.repeat(50)}\n\n`
      writeFileSync(txtPath, header + collected.map((m) => this.formatText(m)).join('\n'), 'utf8')
      this.log('ok', `texte : ${txtPath}`)
      let lastPath = txtPath

      if (c.html) {
        const htmlPath = join(folder, `${base}.html`)
        writeFileSync(htmlPath, this.htmlDoc(`${label} · ${guildName}`, collected.map((m) => this.formatHtml(m)).join('')), 'utf8')
        this.log('ok', `html : ${htmlPath}`)
        lastPath = htmlPath
      }

      this.lastFolder = folder
      this.progress(collected.length, lastPath)
    } catch (err) {
      this.log('error', `écriture : ${err && err.message ? err.message : err}`)
    }

    this.running = false
    this.emit('running', false)
    const stopped = this.cancel ? ' (arrêté)' : ''
    this.log('done', `export terminé${stopped} : ${collected.length} message(s).`)
    this.cancel = false
  }

  getLastFolder() {
    return this.lastFolder || this.outDir || null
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

export default DumpDriver
