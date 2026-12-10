import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  TW,
  TW_DEFAULT_TEMPLATE,
  renderTemplate,
  type TwBot,
  type TwGuildChannels,
  type TwLog,
  type TwState,
  type TwWatch
} from '@shared/twitch'
import BotGateway from './botgateway.js'

const DISCORD_API = 'https://discord.com/api/v10'
const TWITCH_HELIX = 'https://api.twitch.tv/helix'
const MIN_INTERVAL = 30
const DEFAULT_INTERVAL = 60

// ----------------------------------------------------------------- disk shape
interface StoredBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  createdAt: number
  enc: string
}
interface Store {
  bots: StoredBot[]
  twitch: { clientId: string; secretEnc: string | null }
  watches: TwWatch[]
  checkIntervalSec: number
  keepOnline: boolean
  presenceText: string
}

function emptyStore(): Store {
  return {
    bots: [],
    twitch: { clientId: '', secretEnc: null },
    watches: [],
    checkIntervalSec: DEFAULT_INTERVAL,
    keepOnline: false,
    presenceText: 'les lives Twitch 👀'
  }
}

const encOk = (): boolean => {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}
const encStr = (s: string): string => safeStorage.encryptString(s).toString('base64')
const decStr = (b64: string): string | null => {
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'))
  } catch {
    return null
  }
}

export function setupTwitch(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'twitch')
  const storePath = join(dir, 'store.json')

  const load = (): Store => {
    try {
      return { ...emptyStore(), ...(JSON.parse(readFileSync(storePath, 'utf8')) as Store) }
    } catch {
      return emptyStore()
    }
  }
  let store = load()

  const persist = (): void => {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8')
    } catch {
      /* best-effort */
    }
  }

  let logs: TwLog[] = []
  let timer: NodeJS.Timeout | null = null
  let polling = false

  // Twitch app-access-token cache.
  let twToken: string | null = null
  let twTokenExp = 0
  // Twitch login → profile_image_url cache.
  const avatarCache = new Map<string, string>()

  // ---- gateway keeper: makes bots show online (green dot) while app runs ----
  interface GatewayLike {
    isOnline(id: string): boolean
    connect(id: string, token: string, presence: { text: string; type: string; status: string }): void
    updatePresence(id: string, presence: { text: string; type: string; status: string }): void
    disconnect(id: string): void
    disconnectAll(): void
    on(ev: 'online', cb: (e: { id: string }) => void): void
    on(ev: 'offline', cb: (e: { id: string; reason: string; fatal?: boolean }) => void): void
  }
  const gateway = new (BotGateway as unknown as { new (): GatewayLike })()
  const presenceOpts = (): { text: string; type: string; status: string } => ({
    text: store.presenceText,
    type: 'WATCHING',
    status: 'online'
  })
  const botLabel = (id: string): string =>
    store.bots.find((b) => b.id === id)?.botName ?? id.slice(0, 6)

  gateway.on('online', (e) => {
    log('ok', `bot en ligne : ${botLabel(e.id)}`)
    emit()
  })
  gateway.on('offline', (e) => {
    if (e.fatal) log('error', `bot hors ligne (${botLabel(e.id)}) : ${e.reason}`)
    emit()
  })

  /** Reconcile gateway connections with the keepOnline setting. */
  const syncGateway = (): void => {
    if (store.keepOnline) {
      for (const b of store.bots) {
        if (!gateway.isOnline(b.id)) {
          const token = decStr(b.enc)
          if (token) gateway.connect(b.id, token, presenceOpts())
        } else {
          gateway.updatePresence(b.id, presenceOpts())
        }
      }
    } else {
      gateway.disconnectAll()
    }
  }

  // ----------------------------------------------------------------- state
  const publicBot = (b: StoredBot): TwBot => ({
    id: b.id,
    label: b.label,
    botName: b.botName,
    botAvatar: b.botAvatar,
    createdAt: b.createdAt,
    online: gateway.isOnline(b.id)
  })

  const state = (): TwState => ({
    encryptionOk: encOk(),
    bots: store.bots.map(publicBot),
    twitch: { clientId: store.twitch.clientId, hasSecret: !!store.twitch.secretEnc },
    watches: store.watches,
    running: !!timer,
    checkIntervalSec: store.checkIntervalSec,
    keepOnline: store.keepOnline,
    presenceText: store.presenceText,
    logs: logs.slice(-300)
  })

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(TW.event, state())
  }
  const log = (level: string, text: string, watch: string | null = null): void => {
    logs.push({ level, text, watch, at: Date.now() })
    if (logs.length > 400) logs = logs.slice(-300)
    emit()
  }

  // --------------------------------------------------------------- Discord REST
  const discord = async (
    botToken: string,
    path: string,
    init?: { method?: string; body?: unknown }
  ): Promise<Response> =>
    fetch(`${DISCORD_API}${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json'
      },
      body: init?.body ? JSON.stringify(init.body) : undefined
    })

  const botTokenOf = (botId: string): string | null => {
    const b = store.bots.find((x) => x.id === botId)
    return b ? decStr(b.enc) : null
  }

  // --------------------------------------------------------------- Twitch Helix
  const twitchAppToken = async (): Promise<string> => {
    if (twToken && Date.now() < twTokenExp - 60_000) return twToken
    const secret = store.twitch.secretEnc ? decStr(store.twitch.secretEnc) : null
    if (!store.twitch.clientId || !secret) throw new Error('twitch-credentials-missing')
    const url = new URL('https://id.twitch.tv/oauth2/token')
    url.searchParams.set('client_id', store.twitch.clientId)
    url.searchParams.set('client_secret', secret)
    url.searchParams.set('grant_type', 'client_credentials')
    const r = await fetch(url, { method: 'POST' })
    if (!r.ok) throw new Error(`twitch-auth-${r.status}`)
    const data = (await r.json()) as { access_token: string; expires_in: number }
    twToken = data.access_token
    twTokenExp = Date.now() + data.expires_in * 1000
    return twToken
  }

  const helix = async (path: string): Promise<unknown> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await twitchAppToken()
      const r = await fetch(`${TWITCH_HELIX}${path}`, {
        headers: { 'Client-ID': store.twitch.clientId, Authorization: `Bearer ${token}` }
      })
      if (r.status === 401) {
        twToken = null
        continue
      }
      if (!r.ok) throw new Error(`twitch-${r.status}`)
      return r.json()
    }
    throw new Error('twitch-auth-failed')
  }

  interface Stream {
    id: string
    user_login: string
    user_name: string
    game_name: string
    title: string
    viewer_count: number
    thumbnail_url: string
    started_at: string
  }

  const fetchStreams = async (logins: string[]): Promise<Map<string, Stream>> => {
    const out = new Map<string, Stream>()
    // Helix accepts up to 100 user_login params per call.
    for (let i = 0; i < logins.length; i += 100) {
      const batch = logins.slice(i, i + 100)
      const qs = batch.map((l) => `user_login=${encodeURIComponent(l)}`).join('&')
      const data = (await helix(`/streams?${qs}`)) as { data: Stream[] }
      for (const s of data.data) out.set(s.user_login.toLowerCase(), s)
    }
    return out
  }

  const fetchAvatar = async (login: string): Promise<string | null> => {
    const key = login.toLowerCase()
    if (avatarCache.has(key)) return avatarCache.get(key) ?? null
    try {
      const data = (await helix(`/users?login=${encodeURIComponent(login)}`)) as {
        data: { profile_image_url: string }[]
      }
      const url = data.data[0]?.profile_image_url ?? null
      if (url) avatarCache.set(key, url)
      return url
    } catch {
      return null
    }
  }

  // --------------------------------------------------------------- notify
  const mentionParts = (
    w: TwWatch
  ): { prefix: string; allowed: Record<string, unknown> } => {
    switch (w.mentionKind) {
      case 'everyone':
        return { prefix: '@everyone ', allowed: { parse: ['everyone'] } }
      case 'here':
        return { prefix: '@here ', allowed: { parse: ['everyone'] } }
      case 'role':
        return { prefix: `<@&${w.mentionId}> `, allowed: { roles: [w.mentionId] } }
      case 'user':
        return { prefix: `<@${w.mentionId}> `, allowed: { users: [w.mentionId] } }
      default:
        return { prefix: '', allowed: { parse: [] } }
    }
  }

  const sendLive = async (w: TwWatch, s: Stream): Promise<void> => {
    const token = botTokenOf(w.botId)
    if (!token) {
      log('error', 'Bot introuvable ou token illisible', w.twitchLogin)
      return
    }
    const url = `https://www.twitch.tv/${s.user_login}`
    const thumb =
      s.thumbnail_url.replace('{width}', '1280').replace('{height}', '720') + `?t=${Date.now()}`
    const avatar = await fetchAvatar(s.user_login)
    const { prefix, allowed } = mentionParts(w)
    const content =
      prefix +
      renderTemplate(w.template, {
        streamer: s.user_name,
        game: s.game_name || '—',
        title: s.title || '',
        url,
        viewers: s.viewer_count
      })
    const embed = {
      title: s.title || 'Live sur Twitch',
      url,
      color: 0x9146ff,
      author: { name: `${s.user_name} est en live !`, url, icon_url: avatar ?? undefined },
      fields: [
        { name: 'Jeu', value: s.game_name || '—', inline: true },
        { name: 'Viewers', value: String(s.viewer_count), inline: true }
      ],
      image: { url: thumb }
    }
    let sent = 0
    for (const channelId of w.channelIds) {
      try {
        const r = await discord(token, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: { content: content.trim(), embeds: [embed], allowed_mentions: allowed }
        })
        if (r.ok) sent++
        else log('warn', `salon ${channelId} → HTTP ${r.status}`, w.twitchLogin)
      } catch (e) {
        log('error', `salon ${channelId} : ${(e as Error).message}`, w.twitchLogin)
      }
    }
    if (sent) log('love', `live annoncé dans ${sent} salon(s) · ${s.title || '—'}`, w.twitchLogin)
  }

  const sendOffline = async (w: TwWatch): Promise<void> => {
    if (!w.notifyOffline) return
    const token = botTokenOf(w.botId)
    if (!token) return
    const name = w.lastTitle ? w.twitchLogin : w.twitchLogin
    for (const channelId of w.channelIds) {
      try {
        await discord(token, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: {
            content: `⚫ **${name}** a terminé son stream.`,
            allowed_mentions: { parse: [] }
          }
        })
      } catch {
        /* non-fatal */
      }
    }
    log('info', 'stream terminé', w.twitchLogin)
  }

  // --------------------------------------------------------------- poll loop
  const poll = async (): Promise<void> => {
    if (polling) return
    const active = store.watches.filter((w) => w.enabled)
    if (!active.length) return
    if (!store.twitch.clientId || !store.twitch.secretEnc) return
    polling = true
    try {
      const logins = Array.from(new Set(active.map((w) => w.twitchLogin.toLowerCase())))
      const live = await fetchStreams(logins)
      for (const w of active) {
        const s = live.get(w.twitchLogin.toLowerCase())
        w.lastError = null
        if (s) {
          // live now
          if (!w.live || w.lastStreamId !== s.id) {
            w.live = true
            w.lastStreamId = s.id
            w.lastTitle = s.title
            w.lastGame = s.game_name
            w.lastViewers = s.viewer_count
            w.lastThumb = s.thumbnail_url
            w.lastStartedAt = s.started_at
            w.lastNotifiedAt = Date.now()
            await sendLive(w, s)
          } else {
            // still live: refresh light stats for the dashboard
            w.lastViewers = s.viewer_count
            w.lastTitle = s.title
            w.lastGame = s.game_name
          }
        } else if (w.live) {
          // went offline
          w.live = false
          await sendOffline(w)
        }
      }
      persist()
      emit()
    } catch (e) {
      log('error', `vérification : ${(e as Error).message}`)
    } finally {
      polling = false
    }
  }

  const stopLoop = (): void => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }
  const startLoop = (): void => {
    stopLoop()
    const hasWork =
      store.watches.some((w) => w.enabled) && store.twitch.clientId && !!store.twitch.secretEnc
    if (!hasWork) return
    timer = setInterval(() => void poll(), Math.max(MIN_INTERVAL, store.checkIntervalSec) * 1000)
    void poll()
  }

  // --------------------------------------------------------------- handlers
  ipcMain.handle(TW.getState, () => state())

  ipcMain.handle(TW.addBot, async (_e, label: string, token: string) => {
    if (!encOk()) return { ok: false, error: 'encryption-unavailable' }
    const clean = (token ?? '').trim()
    if (!clean) return { ok: false, error: 'empty-token' }
    try {
      const r = await discord(clean, '/users/@me')
      if (!r.ok) return { ok: false, error: `invalid-token-${r.status}` }
      const u = (await r.json()) as { id: string; username: string; avatar: string | null }
      const bot: StoredBot = {
        id: randomUUID(),
        label: (label ?? '').trim() || u.username,
        botName: u.username,
        botAvatar: u.avatar
          ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
          : null,
        createdAt: Date.now(),
        enc: encStr(clean)
      }
      store.bots.push(bot)
      persist()
      log('ok', `bot ajouté : ${bot.botName}`)
      if (store.keepOnline) gateway.connect(bot.id, clean, presenceOpts())
      emit()
      return { ok: true, bot: publicBot(bot) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(TW.removeBot, (_e, id: string) => {
    gateway.disconnect(id)
    store.bots = store.bots.filter((b) => b.id !== id)
    // Disable watches that referenced it.
    for (const w of store.watches) if (w.botId === id) w.enabled = false
    persist()
    startLoop()
    emit()
    return state()
  })

  ipcMain.handle(TW.setTwitchApp, async (_e, clientId: string, clientSecret: string | null) => {
    if (!encOk()) return { ok: false, error: 'encryption-unavailable' }
    store.twitch.clientId = (clientId ?? '').trim()
    if (clientSecret !== null) {
      const s = clientSecret.trim()
      store.twitch.secretEnc = s ? encStr(s) : null
    }
    twToken = null
    persist()
    // Validate by requesting an app token.
    try {
      await twitchAppToken()
      log('ok', 'identifiants Twitch validés')
    } catch (e) {
      log('warn', `Twitch : ${(e as Error).message}`)
      emit()
      return { ok: false, error: (e as Error).message }
    }
    startLoop()
    emit()
    return { ok: true }
  })

  ipcMain.handle(TW.listChannels, async (_e, botId: string): Promise<TwGuildChannels[]> => {
    const token = botTokenOf(botId)
    if (!token) return []
    try {
      const gr = await discord(token, '/users/@me/guilds')
      if (!gr.ok) return []
      const guilds = (await gr.json()) as { id: string; name: string; icon: string | null }[]
      const out: TwGuildChannels[] = []
      for (const g of guilds) {
        try {
          const cr = await discord(token, `/guilds/${g.id}/channels`)
          if (!cr.ok) continue
          const chans = (await cr.json()) as { id: string; name: string; type: number }[]
          out.push({
            guildId: g.id,
            guildName: g.name,
            guildIcon: g.icon
              ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=32`
              : null,
            channels: chans
              .filter((c) => c.type === 0 || c.type === 5)
              .map((c) => ({ id: c.id, name: c.name }))
          })
        } catch {
          /* skip guild */
        }
      }
      return out
    } catch {
      return []
    }
  })

  ipcMain.handle(TW.saveWatch, (_e, data: Partial<TwWatch>): TwWatch => {
    const existing = data.id ? store.watches.find((w) => w.id === data.id) : null
    if (existing) {
      Object.assign(existing, {
        twitchLogin: (data.twitchLogin ?? existing.twitchLogin).toLowerCase().trim(),
        botId: data.botId ?? existing.botId,
        channelIds: data.channelIds ?? existing.channelIds,
        mentionKind: data.mentionKind ?? existing.mentionKind,
        mentionId: data.mentionId ?? existing.mentionId,
        template: data.template ?? existing.template,
        notifyOffline: data.notifyOffline ?? existing.notifyOffline,
        enabled: data.enabled ?? existing.enabled
      })
      persist()
      startLoop()
      emit()
      return existing
    }
    const w: TwWatch = {
      id: randomUUID(),
      twitchLogin: (data.twitchLogin ?? '').toLowerCase().trim(),
      botId: data.botId ?? '',
      channelIds: data.channelIds ?? [],
      mentionKind: data.mentionKind ?? 'none',
      mentionId: data.mentionId ?? '',
      template: data.template ?? TW_DEFAULT_TEMPLATE,
      notifyOffline: data.notifyOffline ?? false,
      enabled: data.enabled ?? true,
      live: false,
      lastStreamId: null,
      lastTitle: null,
      lastGame: null,
      lastViewers: null,
      lastThumb: null,
      lastStartedAt: null,
      lastNotifiedAt: null,
      lastError: null
    }
    store.watches.push(w)
    persist()
    startLoop()
    emit()
    return w
  })

  ipcMain.handle(TW.removeWatch, (_e, id: string) => {
    store.watches = store.watches.filter((w) => w.id !== id)
    persist()
    startLoop()
    emit()
    return state()
  })

  ipcMain.handle(TW.toggleWatch, (_e, id: string, enabled: boolean) => {
    const w = store.watches.find((x) => x.id === id)
    if (w) {
      w.enabled = enabled
      if (!enabled) w.live = false
      persist()
      startLoop()
      emit()
    }
    return state()
  })

  ipcMain.handle(TW.testWatch, async (_e, id: string) => {
    const w = store.watches.find((x) => x.id === id)
    if (!w) return { ok: false, error: 'not-found' }
    const token = botTokenOf(w.botId)
    if (!token) return { ok: false, error: 'bot-missing' }
    const stream: Stream = {
      id: 'test',
      user_login: w.twitchLogin,
      user_name: w.twitchLogin,
      game_name: w.lastGame || 'Just Chatting',
      title: w.lastTitle || '🔔 Notification de test',
      viewer_count: w.lastViewers ?? 0,
      thumbnail_url:
        'https://static-cdn.jtvnw.net/previews-ttv/live_user_{width}x{height}.jpg'.replace(
          'live_user_',
          `live_user_${w.twitchLogin}-`
        ),
      started_at: new Date().toISOString()
    }
    try {
      await sendLive(w, stream)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(TW.checkNow, async () => {
    await poll()
    return state()
  })

  ipcMain.handle(TW.setInterval, (_e, sec: number) => {
    store.checkIntervalSec = Math.max(MIN_INTERVAL, Math.floor(sec) || DEFAULT_INTERVAL)
    persist()
    startLoop()
    emit()
    return state()
  })

  ipcMain.handle(TW.setKeepOnline, (_e, on: boolean, presenceText?: string) => {
    store.keepOnline = !!on
    if (typeof presenceText === 'string') store.presenceText = presenceText.slice(0, 128)
    persist()
    log('info', on ? 'bots : maintien en ligne activé' : 'bots : maintien en ligne désactivé')
    syncGateway()
    emit()
    return state()
  })

  ipcMain.handle(TW.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  // Kick off monitoring if already configured from a previous session.
  startLoop()
  // Reconnect bots to the gateway if the user left "keep online" enabled.
  if (store.keepOnline) syncGateway()

  return () => {
    stopLoop()
    try {
      gateway.disconnectAll()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TW.getState)
    ipcMain.removeHandler(TW.setKeepOnline)
    ipcMain.removeHandler(TW.addBot)
    ipcMain.removeHandler(TW.removeBot)
    ipcMain.removeHandler(TW.setTwitchApp)
    ipcMain.removeHandler(TW.listChannels)
    ipcMain.removeHandler(TW.saveWatch)
    ipcMain.removeHandler(TW.removeWatch)
    ipcMain.removeHandler(TW.toggleWatch)
    ipcMain.removeHandler(TW.testWatch)
    ipcMain.removeHandler(TW.checkNow)
    ipcMain.removeHandler(TW.setInterval)
    ipcMain.removeHandler(TW.clearLogs)
  }
}
