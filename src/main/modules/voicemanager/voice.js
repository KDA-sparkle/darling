import { EventEmitter } from 'node:events'
import { Client } from 'discord.js-selfbot-v13'

const CONNECT_TIMEOUT_MS = 75000

/**
 * Keeps ONE selfbot account connected and drives its voice state (join/leave,
 * mute, deafen, stream, camera) through the gateway VOICE_STATE_UPDATE (op 4).
 * Emits: 'status' { link, tag, error }, 'voice' { ... }, 'log' { level, text, at }.
 */
class VoiceDriver extends EventEmitter {
  constructor() {
    super()
    this.client = null
    this.flags = { mute: false, deaf: false, stream: false, video: false }
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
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

  voiceState() {
    return {
      inVoice: this.inVoice(),
      channelId: this.active.channelId,
      channelName: this.active.channelName,
      guildName: this.active.guildName,
      mute: this.flags.mute,
      deaf: this.flags.deaf,
      stream: this.flags.stream,
      video: this.flags.video
    }
  }

  emitVoice() {
    this.emit('voice', this.voiceState())
  }

  /** Send the raw VOICE_STATE_UPDATE opcode. */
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
        self_video: this.flags.video,
        self_stream: this.flags.stream
      }
    })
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

      // Track our own voice state so the UI mirrors reality.
      client.on('voiceStateUpdate', (oldState, newState) => {
        if (!newState || newState.id !== client.user.id) return
        if (newState.channel) {
          this.active = {
            guildId: newState.guild ? newState.guild.id : null,
            channelId: newState.channel.id,
            channelName: newState.channel.name,
            guildName: newState.guild ? newState.guild.name : null
          }
          this.flags.mute = !!newState.selfMute
          this.flags.deaf = !!newState.selfDeaf
          this.flags.stream = !!newState.streaming
          this.flags.video = !!newState.selfVideo
        } else {
          this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
        }
        this.emitVoice()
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
    if (!this.isOnline()) throw new Error('Connecte d’abord le compte')
    const ch = await this.client.channels.fetch(String(channelId)).catch(() => null)
    if (!ch || !ch.guild || !String(ch.type).toUpperCase().includes('VOICE')) {
      throw new Error('Salon vocal introuvable')
    }
    this.sendOp4(ch.guild.id, ch.id)
    // Optimistic update; the voiceStateUpdate event will confirm.
    this.active = {
      guildId: ch.guild.id,
      channelId: ch.id,
      channelName: ch.name,
      guildName: ch.guild.name
    }
    this.log('ok', `connexion au vocal : ${ch.name}`)
    this.emitVoice()
  }

  leave() {
    if (!this.isOnline()) return
    try {
      this.sendOp4(null, null)
    } catch {
      /* noop */
    }
    const was = this.active.channelName
    this.active = { guildId: null, channelId: null, channelName: null, guildName: null }
    this.flags.stream = false
    this.flags.video = false
    if (was) this.log('ok', `déconnexion du vocal : ${was}`)
    this.emitVoice()
  }

  setFlag(flag, on) {
    if (!['mute', 'deaf', 'stream', 'video'].includes(flag)) return
    this.flags[flag] = !!on
    if (this.inVoice()) {
      try {
        this.sendOp4(this.active.guildId, this.active.channelId)
      } catch (err) {
        this.log('warn', `échec : ${err && err.message ? err.message : err}`)
      }
    }
    this.emitVoice()
  }

  disconnect() {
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
  }
}

export default VoiceDriver
