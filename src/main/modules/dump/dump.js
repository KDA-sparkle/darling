import { EventEmitter } from 'node:events'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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

// Stands for the message list when the HTML page is split around it.
const BODY = '\u0000body\u0000'

// The side file is a run of records: mark, byte length, message count, bytes.
// The first one describes the export, so that it can be finished after a crash.
const MARK = Buffer.from('DPG1')
const HEAD = 12
const SIDE = /^(.+ \(\d+\) \d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)\.(txt|html)\.pages\.part$/

function readAt(fd, position, length) {
  const bytes = Buffer.alloc(length)
  for (let read = 0; read < length; ) {
    const n = readSync(fd, bytes, read, length - read, position + read)
    if (!n) throw new Error('fichier temporaire tronqué')
    read += n
  }
  return bytes
}

/** One output file being built: formatted pages go to a side file as they come. */
class PageSpool {
  constructor(path, separator, format, fd) {
    this.path = path
    this.separator = separator
    this.format = format
    this.pages = [] // [position, length] of each record's bytes
    this.size = 0
    this.side = `${path}.pages.part`
    this.fd = fd ?? openSync(this.side, 'w+')
    this.part = null
  }

  record(bytes, count) {
    const head = Buffer.alloc(HEAD)
    MARK.copy(head)
    head.writeUInt32LE(bytes.length, 4)
    head.writeUInt32LE(count, 8)
    writeFileSync(this.fd, Buffer.concat([head, bytes]))
    const position = this.size + HEAD
    this.size = position + bytes.length
    return [position, bytes.length]
  }

  describe(info) {
    this.record(Buffer.from(JSON.stringify(info), 'utf8'), 0)
  }

  add(messages) {
    if (!messages.length) return
    this.pages.push(this.record(Buffer.from(messages.map(this.format).join(this.separator), 'utf8'), messages.length))
  }

  /** Writes head, the pages from last to first, then tail; named `path` only when whole. */
  assemble(path, head, tail) {
    this.part = `${path}.part`
    const out = openSync(this.part, 'w')
    try {
      writeFileSync(out, head)
      for (let i = this.pages.length - 1; i >= 0; i--) {
        if (i < this.pages.length - 1) writeFileSync(out, this.separator)
        writeFileSync(out, readAt(this.fd, ...this.pages[i]))
      }
      writeFileSync(out, tail)
    } finally {
      closeSync(out)
    }
    renameSync(this.part, path)
  }

  release() {
    // once only: the number may already belong to another file
    if (this.fd === null) return
    try {
      closeSync(this.fd)
    } catch {
      /* already closed */
    }
    this.fd = null
  }

  close() {
    this.release()
    for (const f of [this.side, this.part]) {
      try {
        if (f) rmSync(f, { force: true })
      } catch {
        /* left as a .part file, never mistaken for an export */
      }
    }
  }
}

function headerOf({ label, guildName, channelId }, count) {
  return `Export : ${label}\nServeur : ${guildName}\nSalon ID : ${channelId}\nMessages : ${count}\nDate : ${new Date().toISOString()}\n${'='.repeat(50)}\n\n`
}

/** Finishes the exports a closed app left behind, as "(incomplet)". Only side
 *  files carrying our name pattern and our mark are touched. */
export function recoverExports(outDir) {
  const done = []
  if (!existsSync(outDir)) return done
  for (const dir of readdirSync(outDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const folder = join(outDir, dir.name)
    for (const name of readdirSync(folder)) {
      const m = SIDE.exec(name)
      if (!m) continue
      let spool = null
      let fd = null
      try {
        const side = join(folder, name)
        fd = openSync(side, 'r')
        const size = fstatSync(fd).size
        const records = []
        for (let at = 0; at + HEAD <= size; ) {
          const head = readAt(fd, at, HEAD)
          const length = head.readUInt32LE(4)
          if (!head.subarray(0, 4).equals(MARK) || at + HEAD + length > size) break // cut off mid-write
          records.push({ position: at + HEAD, length, count: head.readUInt32LE(8) })
          at += HEAD + length
        }
        if (!records.length) continue
        const [first, ...pages] = records
        const info = JSON.parse(readAt(fd, first.position, first.length).toString('utf8'))
        const html = m[2] === 'html'
        const path = join(folder, `${m[1]} (incomplet).${m[2]}`)
        spool = new PageSpool(join(folder, `${m[1]}.${m[2]}`), html ? '' : '\n', null, fd)
        fd = null
        // a finished file under either name means only the side file was left
        if (pages.length && !existsSync(path) && !existsSync(spool.path)) {
          spool.pages = pages.map((r) => [r.position, r.length])
          const count = pages.reduce((n, r) => n + r.count, 0)
          const [head, tail] = DumpDriver.prototype.htmlDoc(`${info.label} · ${info.guildName}`, BODY).split(BODY)
          spool.assemble(path, html ? head : headerOf(info, count), html ? tail : '')
          done.push(path)
        }
        spool.close()
      } catch {
        /* unreadable for now: left in place, tried again at the next launch */
        spool?.release()
      } finally {
        if (fd !== null) closeSync(fd)
      }
    }
  }
  return done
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
    // closing the app: the loop will not get to run again, so finish the files now
    this.flush?.()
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

    let count = 0
    let complete = false
    let failed = false
    let written = false
    let spools = []
    let finish = () => {}
    try {
      const guildName = channel.guild ? channel.guild.name : 'Messages privés'
      const label = this.channelLabel(channel)
      const folder = join(this.outDir, fixName(guildName))
      if (!existsSync(folder)) mkdirSync(folder, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const base = join(folder, `${fixName(label)} (${channel.id}) ${stamp}`)

      // Pages arrive newest first: each one goes to disk at once, and the file is
      // assembled from the last page back. Only the page positions stay in memory.
      spools.push(new PageSpool(`${base}.txt`, '\n', (m) => this.formatText(m)))
      if (c.html) spools.push(new PageSpool(`${base}.html`, '', (m) => this.formatHtml(m)))
      const info = { label, guildName, channelId: channel.id }
      for (const spool of spools) spool.describe(info)

      // Assembles the files once, whether the loop ends or the client is dropped.
      finish = () => {
        if (written) return
        written = true
        // A stopped or interrupted export is kept, and says so in its name.
        const mark = complete ? '' : ' (incomplet)'
        const header = headerOf(info, count)
        const [head, tail] = this.htmlDoc(`${label} · ${guildName}`, BODY).split(BODY)
        let lastPath = null
        for (const spool of spools) {
          const html = spool.path.endsWith('.html')
          const path = spool.path.replace(/\.(txt|html)$/, `${mark}.$1`)
          spool.assemble(path, html ? head : header, html ? tail : '')
          spool.close()
          this.log(complete ? 'ok' : 'warn', `${html ? 'html' : 'texte'} : ${path}`)
          lastPath = path
        }
        this.lastFolder = folder
        this.progress(count, lastPath)
      }
      this.flush = () => {
        try {
          finish()
        } catch (err) {
          // the side files stay: finished at the next launch
          failed = true
          this.log('error', `écriture : ${err && err.message ? err.message : err}`)
          for (const spool of spools) spool.release()
          spools = []
        }
      }

      let before
      this.log('info', limit ? `récupération (max ${limit})...` : 'récupération de tout l’historique...')
      this.progress(0, null)
      while (!this.cancel) {
        let batch
        try {
          // not cached by the client, or memory would grow with the history
          batch = await channel.messages.fetch({ limit: PAGE, ...(before ? { before } : {}) }, { cache: false })
          if (written || !spools.length) break // already finished by dropClient
        } catch (err) {
          this.log('error', `récupération : ${err && err.message ? err.message : err}`)
          break
        }
        if (!batch || batch.size === 0) {
          complete = true
          break
        }
        const arr = [...batch.values()]
        before = arr[arr.length - 1].id
        const page = limit ? arr.slice(0, limit - count) : arr
        count += page.length
        page.reverse() // oldest first
        for (const spool of spools) spool.add(page)
        this.progress(count, null)
        if (limit && count >= limit) {
          complete = true
          break
        }
        await this.wait(FETCH_DELAY_MS)
      }

      if (spools.length) finish()
    } catch (err) {
      failed = true
      this.log('error', `écriture : ${err && err.message ? err.message : err}`)
    } finally {
      this.flush = null
      for (const spool of spools) spool.close()
    }

    this.running = false
    this.emit('running', false)
    if (failed) this.log('error', 'export échoué : aucun fichier incomplet n’est présenté comme terminé.')
    else if (complete) this.log('done', `export terminé : ${count} message(s).`)
    else this.log('done', `export incomplet${this.cancel ? ' (arrêté)' : ''} : ${count} message(s).`)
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
