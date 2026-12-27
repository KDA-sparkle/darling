import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

function isVoiceChannel(ch) {
  if (!ch) return false
  const t = String(ch.type || '').toUpperCase()
  return t.includes('VOICE') || t.includes('STAGE') || typeof ch.bitrate === 'number'
}

/**
 * One extra selfbot account used for bulk join/leave. Lightweight: logs in and
 * drives its voice state through op 4. Confirms its channel via its own
 * voiceStateUpdate.
 */
class SecondaryClient extends EventEmitter {
  constructor(id, token, label) {
    super()
    this.id = id
    this.token = token.trim()
    this.label = label
    this.client = null
    this.link = 'offline'
    this.inVoice = false
    this.channelId = null
    this.channelName = null
    this.guildId = null
  }

  snapshot() {
    return {
      id: this.id,
      link: this.link,
      inVoice: this.inVoice,
      channelId: this.channelId,
      channelName: this.channelName
    }
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  async connect() {
    if (this.isOnline()) return true
    this.link = 'connecting'
    this.emit('change')
    const client = new Client({ checkUpdate: false })
    this.client = client
    try {
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('timeout')), CONNECT_TIMEOUT_MS)
        client.once('ready', () => {
          clearTimeout(to)
          resolve()
        })
        client.login(this.token).catch((err) => {
          clearTimeout(to)
          reject(err)
        })
      })
      this.link = 'online'
      client.on('voiceStateUpdate', (_old, ns) => {
        if (!ns || ns.id !== client.user.id) return
        if (ns.channel) {
          this.inVoice = true
          this.channelId = ns.channel.id
          this.channelName = ns.channel.name
          this.guildId = ns.guild ? ns.guild.id : null
        } else {
          this.inVoice = false
          this.channelId = null
          this.channelName = null
          this.guildId = null
        }
        this.emit('change')
      })
      this.emit('change')
      return true
    } catch (err) {
      this.link = 'error'
      this.emit('log', { level: 'warn', text: `${this.label}: ${err && err.message ? err.message : err}` })
      try {
        client.destroy()
      } catch {
        /* noop */
      }
      this.client = null
      this.emit('change')
      return false
    }
  }

  broadcastOp4(guildId, channelId) {
    if (!this.isOnline() || !this.client.ws || typeof this.client.ws.broadcast !== 'function') {
      throw new Error('gateway non connectée')
    }
    this.client.ws.broadcast({
      op: 4,
      d: { guild_id: guildId, channel_id: channelId, self_mute: false, self_deaf: false, self_video: false }
    })
  }

  async join(channelId) {
    if (!(await this.connect())) return false
    const ch = await this.client.channels.fetch(String(channelId)).catch(() => null)
    if (!ch || !ch.guild || !isVoiceChannel(ch)) return false
    this.broadcastOp4(ch.guild.id, ch.id)
    this.inVoice = true
    this.channelId = ch.id
    this.channelName = ch.name
    this.guildId = ch.guild.id
    this.emit('change')
    return true
  }

  leave() {
    if (!this.isOnline() || !this.guildId) return false
    try {
      this.broadcastOp4(this.guildId, null)
    } catch {
      return false
    }
    this.inVoice = false
    this.channelId = null
    this.channelName = null
    this.guildId = null
    this.emit('change')
    return true
  }

  destroy() {
    try {
      if (this.guildId) this.leave()
    } catch {
      /* noop */
    }
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.link = 'offline'
    this.inVoice = false
    this.channelId = null
  }
}

/**
 * Keeps ONE primary selfbot account connected and drives its voice state,
 * telemetry, automations and participants, plus a pool of secondary accounts.
 * Emits: 'status', 'voice', 'session', 'participants', 'secondaries', 'log'.
 */
class VoiceDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.flags = { mute: false, deaf: false, stream: false, video: false }
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.sessionStart = null
    this.automation = {
      autoReconnect: false,
      leaveWhenAlone: false,
      autoFollow: false,
      followTargetId: '',
      disconnectMinutes: 0
    }
    this.lastChannel = null // { guildId, channelId } for auto-reconnect
    this.intentionalLeave = false
    this.disconnectTimer = null
    this.reconnectTimer = null
    this.secondaries = new Map()
    this._vsu = null
  }

  log(level, text) {
    this.emit('log', { level, text, at: Date.now() })
  }

  isOnline() {
    return !!(this.client && this.client.user)
  }

  inVoice() {
    return !!this.active.channelId
  }

  setAutomation(patch) {
    this.automation = { ...this.automation, ...(patch || {}) }
    if (this.inVoice()) this.armDisconnectTimer()
    else this.clearDisconnectTimer()
  }

  voiceState() {
    return {
      inVoice: this.inVoice(),
      channelId: this.active.channelId,
      channelName: this.active.channelName,
      guildName: this.active.guildName,
      mute: this.flags.mute,
      deaf: this.flags.deaf,
      stream: this.flags.stream,
      video: this.flags.video,
      sessionStart: this.sessionStart
    }
  }

  emitVoice() {
    this.emit('voice', this.voiceState())
  }

  emitSecondaries() {
    this.emit(
      'secondaries',
      [...this.secondaries.values()].map((s) => s.snapshot())
    )
  }

  // ---- telemetry -----------------------------------------------------------
  startSession() {
    if (this.sessionStart == null) this.sessionStart = Date.now()
  }

  endSession() {
    if (this.sessionStart == null) return
    const endedAt = Date.now()
    const seconds = Math.max(0, Math.round((endedAt - this.sessionStart) / 1000))
    this.emit('session', {
      channelName: this.active.channelName || '?',
      guildName: this.active.guildName,
      startedAt: this.sessionStart,
      endedAt,
      seconds
    })
    this.sessionStart = null
  }

  // ---- timers --------------------------------------------------------------
  clearReconnectTimer() {
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
  }

  clearDisconnectTimer() {
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer)
      this.disconnectTimer = null
    }
  }

  armDisconnectTimer() {
    this.clearDisconnectTimer()
    const mins = Number(this.automation.disconnectMinutes) || 0
    if (mins <= 0 || !this.inVoice()) return
    this.disconnectTimer = setTimeout(
      () => {
        if (this.inVoice()) {
          this.log('ok', `minuteur écoulé (${mins} min), déconnexion`)
          this.leave()
        }
      },
      mins * 60 * 1000
    )
  }

  // ---- gateway sends -------------------------------------------------------
  sendOp4(guildId, channelId) {
    if (!this.isOnline() || !this.client.ws || typeof this.client.ws.broadcast !== 'function') {
      throw new Error('Gateway non connectée')
    }
    this.client.ws.broadcast({
      op: 4,
      d: {
        guild_id: guildId,
        channel_id: channelId,
        self_mute: this.flags.mute,
        self_deaf: this.flags.deaf,
        self_video: this.flags.video
      }
    })
  }

  sendStream(on) {
    if (!this.isOnline() || !this.client.ws || typeof this.client.ws.broadcast !== 'function') return
    const { guildId, channelId } = this.active
    if (!guildId || !channelId) return
    if (on) {
      this.client.ws.broadcast({
        op: 18,
        d: { type: 'guild', guild_id: guildId, channel_id: channelId, preferred_region: null }
      })
    } else {
      const uid = this.client.user ? this.client.user.id : ''
      this.client.ws.broadcast({ op: 22, d: { stream_key: `guild:${guildId}:${channelId}:${uid}` } })
    }
  }

  // ---- participants --------------------------------------------------------
  emitParticipants() {
    if (!this.inVoice() || !this.isOnline()) {
      this.emit('participants', [])
      return
    }
    const ch = this.client.channels.cache.get(this.active.channelId)
    const members = ch && ch.members ? [...ch.members.values()] : []
    this.emit(
      'participants',
      members.map((m) => {
        const vs = m.voice || {}
        return {
          id: m.id,
          name: m.displayName || (m.user ? m.user.username : m.id),
          bot: !!(m.user && m.user.bot),
          mute: !!(vs.selfMute || vs.mute),
          deaf: !!(vs.selfDeaf || vs.deaf),
          stream: !!vs.streaming,
          video: !!vs.selfVideo
        }
      })
    )
  }

  // ---- automations (own + others) -----------------------------------------
  handleOwnLeave() {
    this.endSession()
    this.sendStream(false)
    const wasName = this.active.channelName
    const last = this.lastChannel
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.flags.stream = false
    this.flags.video = false
    this.clearDisconnectTimer()
    if (wasName) this.log('ok', `quitté le vocal : ${wasName}`)
    this.emitVoice()
    this.emitParticipants()

    if (!this.intentionalLeave && this.automation.autoReconnect && last) {
      this.log('warn', 'drop inattendu, reconnexion dans 3s')
      this.clearReconnectTimer()
      this.reconnectTimer = setTimeout(() => {
        if (this.automation.autoReconnect && !this.inVoice() && this.isOnline()) {
          this.join(last.channelId).catch((err) => this.log('error', err && err.message ? err.message : String(err)))
        }
      }, 3000)
    }
    this.intentionalLeave = false
  }

  handleOwnJoin(ns) {
    this.active = {
      guildId: ns.guild ? ns.guild.id : null,
      channelId: ns.channel.id,
      channelName: ns.channel.name,
      guildName: ns.guild ? ns.guild.name : null
    }
    this.lastChannel = { guildId: this.active.guildId, channelId: this.active.channelId }
    this.flags.mute = !!ns.selfMute
    this.flags.deaf = !!ns.selfDeaf
    this.flags.stream = !!ns.streaming
    this.flags.video = !!ns.selfVideo
    this.startSession()
    this.armDisconnectTimer()
    this.emitVoice()
    this.emitParticipants()
  }

  checkLeaveWhenAlone() {
    if (!this.automation.leaveWhenAlone || !this.inVoice()) return
    const ch = this.client.channels.cache.get(this.active.channelId)
    const members = ch && ch.members ? [...ch.members.values()] : []
    const humans = members.filter((m) => !(m.user && m.user.bot))
    if (humans.length <= 1) {
      this.log('ok', 'seul dans le vocal, déconnexion')
      this.leave()
    }
  }

  checkAutoFollow(member, ns) {
    if (!this.automation.autoFollow || !this.automation.followTargetId) return
    if (String(member.id) !== String(this.automation.followTargetId)) return
    if (ns && ns.channel && ns.channel.id !== this.active.channelId) {
      this.log('ok', `suivi de ${member.user ? member.user.username : member.id} vers ${ns.channel.name}`)
      this.join(ns.channel.id).catch((err) => this.log('error', err && err.message ? err.message : String(err)))
    }
  }

  // ---- hub mode ------------------------------------------------------------
  // The primary account's voiceStateUpdate listener, attachable to a shared
  // client that the hub owns (so we never create or destroy the login here).
  attach() {
    this.detach()
    if (!this.client) return
    this._vsu = (oldState, newState) => {
      try {
        const client = this.client
        if (!client || !client.user) return
        const member = (newState && newState.member) || (oldState && oldState.member)
        if (newState && newState.id === client.user.id) {
          if (newState.channel) this.handleOwnJoin(newState)
          else this.handleOwnLeave()
          return
        }
        // others: only care while we are in a channel
        if (!this.inVoice()) return
        if (member) this.checkAutoFollow(member, newState)
        const touchesOurs =
          (oldState && oldState.channelId === this.active.channelId) ||
          (newState && newState.channelId === this.active.channelId)
        if (touchesOurs) {
          this.emitParticipants()
          this.checkLeaveWhenAlone()
        }
      } catch (err) {
        this.log('warn', `vsu: ${err && err.message ? err.message : err}`)
      }
    }
    this.client.on('voiceStateUpdate', this._vsu)
  }

  detach() {
    if (this.client && this._vsu) {
      try {
        this.client.off('voiceStateUpdate', this._vsu)
      } catch {
        /* noop */
      }
    }
    this._vsu = null
  }

  // Hub mode: the shared client is handed in from outside, not created here.
  useClient(client) {
    this.dropClient()
    this.client = client
    this.attach()
  }

  dropClient() {
    this.clearReconnectTimer()
    this.detach()
    for (const sec of this.secondaries.values()) sec.destroy()
    this.secondaries.clear()
    this.endSession()
    this.clearDisconnectTimer()
    this.client = null
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.flags.stream = false
    this.flags.video = false
    this.emitVoice()
    this.emitParticipants()
    this.emitSecondaries()
  }

  // ---- lifecycle -----------------------------------------------------------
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
          () =>
            reject(
              new Error(
                lastDiag ? `timeout, ${lastDiag}` : 'Discord ne répond pas (timeout). Token expiré ou réseau bloqué ?'
              )
            ),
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
          const base =
            err && err.code === 'TOKEN_INVALID' ? 'Token invalide.' : (err && err.message) || 'login échoué'
          reject(new Error(lastDiag && !/invalide/i.test(base) ? `${base}, ${lastDiag}` : base))
        })
      })

      const tag = client.user ? client.user.tag : null
      this.emit('status', { link: 'online', tag, error: null })
      this.log('love', `en ligne : ${tag} ♥`)

      client.on('voiceStateUpdate', (oldState, newState) => {
        try {
          const member = (newState && newState.member) || (oldState && oldState.member)
          if (newState && newState.id === client.user.id) {
            if (newState.channel) this.handleOwnJoin(newState)
            else this.handleOwnLeave()
            return
          }
          // others: only care while we are in a channel
          if (!this.inVoice()) return
          if (member) this.checkAutoFollow(member, newState)
          const touchesOurs =
            (oldState && oldState.channelId === this.active.channelId) ||
            (newState && newState.channelId === this.active.channelId)
          if (touchesOurs) {
            this.emitParticipants()
            this.checkLeaveWhenAlone()
          }
        } catch (err) {
          this.log('warn', `vsu: ${err && err.message ? err.message : err}`)
        }
      })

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

  async join(channelId) {
    this.clearReconnectTimer()
    if (!this.isOnline()) throw new Error('Connecte d’abord le compte')
    const ch = await this.client.channels.fetch(String(channelId)).catch(() => null)
    if (!ch || !ch.guild || !isVoiceChannel(ch)) throw new Error('Salon vocal introuvable')
    this.intentionalLeave = false
    this.sendOp4(ch.guild.id, ch.id)
    this.active = {
      guildId: ch.guild.id,
      channelId: ch.id,
      channelName: ch.name,
      guildName: ch.guild.name
    }
    this.lastChannel = { guildId: ch.guild.id, channelId: ch.id }
    this.startSession()
    this.armDisconnectTimer()
    this.log('ok', `connexion au vocal : ${ch.name}`)
    this.emitVoice()
    this.emitParticipants()
  }

  leave() {
    this.clearReconnectTimer()
    if (!this.isOnline()) return
    this.intentionalLeave = true
    this.sendStream(false)
    try {
      this.sendOp4(null, null)
    } catch {
      /* noop */
    }
    this.endSession()
    const was = this.active.channelName
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.flags.stream = false
    this.flags.video = false
    this.clearDisconnectTimer()
    if (was) this.log('ok', `déconnexion du vocal : ${was}`)
    this.emitVoice()
    this.emitParticipants()
  }

  setFlag(flag, on) {
    if (!['mute', 'deaf', 'stream', 'video'].includes(flag)) return
    this.flags[flag] = !!on
    if (this.inVoice()) {
      try {
        this.sendOp4(this.active.guildId, this.active.channelId)
        if (flag === 'stream') this.sendStream(!!on)
      } catch (err) {
        this.log('warn', `échec : ${err && err.message ? err.message : err}`)
      }
    }
    this.emitVoice()
  }

  // ---- multi-account -------------------------------------------------------
  syncSecondaries(list) {
    // list: [{ id, token, label }]. Add new, update labels, drop removed.
    const keep = new Set()
    for (const item of list) {
      keep.add(item.id)
      let sec = this.secondaries.get(item.id)
      if (sec && sec.token !== String(item.token).trim()) {
        sec.destroy()
        this.secondaries.delete(item.id)
        sec = null
      }
      if (!sec) {
        sec = new SecondaryClient(item.id, item.token, item.label)
        sec.on('change', () => this.emitSecondaries())
        sec.on('log', (l) => this.log(l.level, l.text))
        this.secondaries.set(item.id, sec)
        sec.connect().catch(() => {})
      } else {
        sec.label = item.label
      }
    }
    for (const [id, sec] of [...this.secondaries.entries()]) {
      if (!keep.has(id)) {
        sec.destroy()
        this.secondaries.delete(id)
      }
    }
    this.emitSecondaries()
  }

  async joinAll(channelId) {
    const target = channelId || this.active.channelId
    if (!target) {
      this.log('warn', 'aucun salon cible pour « Rejoindre tout »')
      return
    }
    let n = 0
    for (const sec of this.secondaries.values()) {
      try {
        if (await sec.join(target)) n += 1
      } catch {
        /* noop */
      }
    }
    this.log('ok', `${n} compte(s) secondaire(s) connecté(s)`)
    this.emitSecondaries()
  }

  leaveAll() {
    let n = 0
    for (const sec of this.secondaries.values()) {
      if (sec.leave()) n += 1
    }
    this.log('ok', `${n} compte(s) secondaire(s) déconnecté(s)`)
    this.emitSecondaries()
  }

  leaveSecondary(id) {
    const sec = this.secondaries.get(id)
    if (sec) {
      sec.leave()
      this.emitSecondaries()
    }
  }

  disconnect() {
    this.clearReconnectTimer()
    for (const sec of this.secondaries.values()) sec.destroy()
    this.secondaries.clear()
    this.endSession()
    this.clearDisconnectTimer()
    if (this.client) {
      try {
        this.client.destroy()
      } catch {
        /* noop */
      }
    }
    this.client = null
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.emit('status', { link: 'offline', tag: null, error: null })
    this.emitVoice()
    this.emitParticipants()
    this.emitSecondaries()
  }
}

export default VoiceDriver
