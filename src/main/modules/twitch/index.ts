import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  TW,
  TW_DEFAULT_TEMPLATE,
  renderTemplate,
  type TwBot,
  type TwBotActivityType,
  type TwBotGuild,
  type TwBotStatus,
  type TwGuildChannels,
  type TwLog,
  type TwState,
  type TwWatch
} from '@shared/twitch'
import type { BhLink } from '@shared/bots'
import { botHub, type BotLink, type BotPresence } from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { botModule, botRuns, type BotSwitches } from '@shared/botmodules'
import {
  onBotRemoved,
  addBotValidated,
  importLegacyBots,
  listBots,
  revealBot,
  removeBot as vaultRemoveBot,
  updateBotProfile
} from '../../bots/vault'
import { moduleLog } from '../../logging'
import { notifyLog } from '../notifications'
import type { LinkTwBot } from '@shared/link'
import { documentFile, parseObject } from '../../vaultFile'
import { sealedList, isUnreadable } from '../../sealedUrl'

const flog = moduleLog('twitch')

const DISCORD_API = 'https://discord.com/api/v10'
const TWITCH_HELIX = 'https://api.twitch.tv/helix'
const MIN_INTERVAL = 30
const DEFAULT_INTERVAL = 60

// ----------------------------------------------------------------- disk shape
// Bot tokens + base profile live in the shared vault now; only the per-bot
// presence preferences (status/activity/banner) stay here, keyed by vault id.
interface BotPrefs {
  botBanner: string | null
  status: TwBotStatus
  activityType: TwBotActivityType
  activityText: string
  activityUrl: string
}

function prefsDefaults(): BotPrefs {
  return { botBanner: null, status: 'online', activityType: 'WATCHING', activityText: '', activityUrl: '' }
}

// Old store.bots entries, imported into the vault once then dropped.
interface LegacyBot {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  botBanner: string | null
  enc: string
  status?: TwBotStatus
  activityType?: TwBotActivityType
  activityText?: string
  activityUrl?: string
}
interface Store {
  botPrefs: Record<string, BotPrefs>
  twitch: { clientId: string; secretEnc: string | null }
  watches: TwWatch[]
  checkIntervalSec: number
  keepOnline: boolean
  presenceText: string
  /** The Bot Hub switches of the alerts, one per bot. */
  botSwitches?: BotSwitches
  /** watch id -> the stream whose announcement failed, and whether no channel got it. */
  failed?: Record<string, { stream: string; unsent: boolean }>
  botsMigrated?: boolean
  bots?: LegacyBot[]
}

function emptyStore(): Store {
  return {
    botPrefs: {},
    twitch: { clientId: '', secretEnc: null },
    watches: [],
    checkIntervalSec: DEFAULT_INTERVAL,
    keepOnline: false,
    presenceText: 'les lives Twitch 👀',
    botsMigrated: true
  }
}

// Hub link -> twitch's boolean "online".
const isLive = (l: BotLink): boolean => l === 'live'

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

// ---- Phone Link bridge -----------------------------------------------------
// Lets the Phone Link host read the shared bots' presence + name and set them,
// with no IPC round-trip. setupTwitch wires it; null until then.
export interface TwitchLinkBridge {
  list(): { keepOnline: boolean; bots: LinkTwBot[] }
  setPresence(botId: string, presence: { status: string; activityType: string; activityText: string; activityUrl: string }): boolean
  setUsername(botId: string, name: string): Promise<{ ok: boolean; error?: string }>
  setKeepOnline(on: boolean): void
}
let twitchBridge: TwitchLinkBridge | null = null
export const twitchLink = {
  list: (): { keepOnline: boolean; bots: LinkTwBot[] } => twitchBridge?.list() ?? { keepOnline: false, bots: [] },
  setPresence: (
    botId: string,
    presence: { status: string; activityType: string; activityText: string; activityUrl: string }
  ): boolean => twitchBridge?.setPresence(botId, presence) ?? false,
  setUsername: (botId: string, name: string): Promise<{ ok: boolean; error?: string }> =>
    twitchBridge?.setUsername(botId, name) ?? Promise.resolve({ ok: false, error: 'offline' }),
  setKeepOnline: (on: boolean): void => twitchBridge?.setKeepOnline(on)
}

export function setupTwitch(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'twitch')
  const storePath = join(dir, 'store.json')

  // Holds old bot tokens and the Twitch app secret: never replaced when unreadable.
  const isList = (v: unknown): boolean => v === undefined || Array.isArray(v)
  const disk = documentFile<Store>(storePath, {
    name: 'twitch',
    parse: (text) => parseObject(text, (o) => isList(o.watches) && isList(o.bots)),
    empty: emptyStore
  })
  const load = (): Store => ({ ...emptyStore(), ...disk.load() })
  let store = load()
  if (!store.botPrefs) store.botPrefs = {}

  const watchSecret = sealedList('twitch', storePath)
  watchSecret([store.twitch.secretEnc])
  const persist = (quiet?: boolean): void => {
    if (disk.save(store, quiet)) watchSecret([store.twitch.secretEnc])
  }

  // One-time import of any bot stored by the old Twitch module into the shared
  // vault, keeping the SAME id so watches keep pointing at it; its presence
  // preferences move into botPrefs.
  // What did not reach the vault stays here and is retried at the next launch. The
  // old list itself is the marker: old stores had no `botsMigrated` flag.
  if (Array.isArray(store.bots)) {
    const left = importLegacyBots(store.bots)
    for (const b of store.bots) {
      if (left.includes(b)) continue
      store.botPrefs[b.id] ??= {
        botBanner: b.botBanner ?? null,
        status: b.status ?? 'online',
        activityType: b.activityType ?? 'WATCHING',
        activityText: b.activityText ?? '',
        activityUrl: b.activityUrl ?? ''
      }
    }
    if (left.length) store.bots = left
    else delete store.bots
    store.botsMigrated = !left.length
    persist(true) // automatic: the user changed nothing
  }

  let logs: TwLog[] = []
  let timer: NodeJS.Timeout | null = null
  let polling = false

  // Twitch app-access-token cache.
  let twToken: string | null = null
  let twTokenExp = 0
  // Twitch login → profile_image_url cache.
  const avatarCache = new Map<string, string>()

  // ---- gateway keeper: makes bots show online (green dot) via the shared hub --
  // botIds currently acquired through the hub by this module.
  const connected = new Set<string>()

  const botLabel = (id: string): string =>
    listBots().find((b) => b.id === id)?.botName ?? id.slice(0, 6)

  const prefsOf = (id: string): BotPrefs => store.botPrefs[id] ?? prefsDefaults()

  /** Each bot shows its own activity; falls back to the shared default text. */
  const presenceOf = (id: string): BotPresence => {
    const p = prefsOf(id)
    return {
      status: p.status || 'online',
      activityType: p.activityType || 'WATCHING',
      activityText: p.activityText || store.presenceText,
      activityUrl: p.activityUrl || ''
    }
  }

  const isOnline = (id: string): boolean => isLive(botHub.statusOf(id).link)

  const acquireBot = (botId: string): void => {
    const token = revealBot(botId)
    if (!token) {
      flog.error(`token illisible pour ${botLabel(botId)} (chiffrement ?)`)
      return
    }
    connected.add(botId)
    // intents 0: twitch only wants the bot ONLINE with an activity, no events.
    botHub.acquire(botId, 'twitch', token, 0, {
      onReady: () => {
        log('ok', `bot en ligne : ${botLabel(botId)}`)
        flog.info(`bot en ligne : ${botLabel(botId)}`)
        emit()
      },
      onStatus: () => emit()
    }, presenceOf(botId))
  }

  const releaseBot = (botId: string): void => {
    if (connected.has(botId)) {
      botHub.release(botId, 'twitch')
      connected.delete(botId)
    }
  }

  /** Reconcile gateway connections with the keepOnline setting. */
  const syncGateway = (): void => {
    if (store.keepOnline) {
      for (const b of listBots()) {
        if (!connected.has(b.id)) acquireBot(b.id)
        else botHub.setPresence(b.id, 'twitch', presenceOf(b.id))
      }
    } else {
      for (const id of Array.from(connected)) releaseBot(id)
    }
  }

  const setKeepOnlineState = (on: boolean): void => {
    store.keepOnline = on
    persist()
    log('info', on ? 'bots : maintien en ligne activé' : 'bots : maintien en ligne désactivé')
    syncGateway()
    emit()
  }

  // ----------------------------------------------------------------- state
  const publicBot = (b: { id: string; label: string; botName: string | null; botAvatar: string | null }): TwBot => {
    const p = prefsOf(b.id)
    return {
      id: b.id,
      label: b.label,
      botName: b.botName,
      botAvatar: b.botAvatar,
      botBanner: p.botBanner,
      createdAt: 0,
      status: p.status,
      activityType: p.activityType,
      activityText: p.activityText,
      activityUrl: p.activityUrl,
      online: isOnline(b.id)
    }
  }

  // The hub switches the alerts of a bot; "keep online" stays a setting of its own.
  botRegistry.register({
    id: 'twitch',
    get: () => {
      const online = Array.from(connected).some((id) => isOnline(id))
      return { enabled: store.keepOnline, link: !store.keepOnline ? 'offline' : online || !connected.size ? 'live' : 'connecting' }
    },
    setEnabled: (on) => setKeepOnlineState(on),
    of: (botId) => {
      const mine = store.watches.filter((w) => w.botId === botId)
      const active = mine.filter((w) => w.enabled)
      return botModule('twitch', {
        running: true,
        switches: store.botSwitches,
        botId,
        configured: mine.length > 0,
        missing: !mine.length
          ? 'bh.need.twitch'
          : !active.length
            ? 'bh.need.paused'
            : !store.twitch.clientId || !store.twitch.secretEnc
              ? 'bh.need.twitchApp'
              : null,
        error: active.length && !revealBot(botId) ? 'bh.err.token' : (active.find((w) => w.lastError)?.lastError ?? null)
      })
    },
    setBot: (botId, on) => {
      store.botSwitches = { ...store.botSwitches, [botId]: on }
      if (!on) for (const w of store.watches) if (w.botId === botId) w.live = false
      persist()
      startLoop()
      emit()
    }
  })

  // Removed from the hub or from any page: nothing of this bot keeps running.
  const offRemoved = onBotRemoved((botId) => {
    releaseBot(botId)
    delete store.botPrefs[botId]
    for (const w of store.watches) if (w.botId === botId) w.enabled = false
    persist()
    startLoop()
    emit()
  })

  const state = (): TwState => ({
    encryptionOk: encOk(),
    bots: listBots().map(publicBot),
    twitch: { clientId: store.twitch.clientId, hasSecret: !!store.twitch.secretEnc && !isUnreadable(store.twitch.secretEnc) },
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
    botRegistry.touch()
  }
  const log = (level: string, text: string, watch: string | null = null): void => {
    logs.push({ level, text, watch, at: Date.now() })
      notifyLog('twitch', level, text, watch)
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
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000)
    })

  const botTokenOf = (botId: string): string | null => revealBot(botId)

  // --------------------------------------------------------------- Twitch Helix
  const twitchAppToken = async (): Promise<string> => {
    if (twToken && Date.now() < twTokenExp - 60_000) return twToken
    const secret = store.twitch.secretEnc ? decStr(store.twitch.secretEnc) : null
    if (!store.twitch.clientId || !secret) throw new Error('twitch-credentials-missing')
    const url = new URL('https://id.twitch.tv/oauth2/token')
    url.searchParams.set('client_id', store.twitch.clientId)
    url.searchParams.set('client_secret', secret)
    url.searchParams.set('grant_type', 'client_credentials')
    const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(15_000) })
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
        headers: { 'Client-ID': store.twitch.clientId, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000)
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

  const TEST_STREAM = 'test'
  const noteFailure = (w: TwWatch, stream: string, unsent: boolean): void => {
    if (stream !== TEST_STREAM) store.failed = { ...store.failed, [w.id]: { stream, unsent } }
  }
  /** A failed announcement, as opposed to Twitch not answering. */
  const isSendError = (e: string | null): boolean => !!e && (e === 'bh.err.revoked' || e.startsWith('bh.err.discord'))

  const sendLive = async (w: TwWatch, s: Stream): Promise<void> => {
    const token = botTokenOf(w.botId)
    if (!token) {
      log('error', 'Bot introuvable ou token illisible', w.twitchLogin)
      noteFailure(w, s.id, true)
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
        game: s.game_name || '-',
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
        { name: 'Jeu', value: s.game_name || '-', inline: true },
        { name: 'Viewers', value: String(s.viewer_count), inline: true }
      ],
      image: { url: thumb }
    }
    let sent = 0
    let refused = false
    let revoked = false
    for (const channelId of w.channelIds) {
      try {
        const r = await discord(token, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: { content: content.trim(), embeds: [embed], allowed_mentions: allowed }
        })
        if (r.ok) sent++
        else {
          if (r.status === 401) revoked = true
          if (r.status === 403) refused = true
          log('warn', `salon ${channelId} → HTTP ${r.status}`, w.twitchLogin)
        }
      } catch (e) {
        log('error', `salon ${channelId} : ${(e as Error).message}`, w.twitchLogin)
      }
    }
    const complete = sent === w.channelIds.length
    w.lastError = complete
      ? null
      : revoked
        ? 'bh.err.revoked'
        : sent
          ? 'bh.err.discordPartial'
          : refused
            ? 'bh.err.discordRefused'
            : 'bh.err.discordFailed'
    // A test says nothing about the announcement of the live.
    if (s.id !== TEST_STREAM) {
      if (complete) delete store.failed?.[w.id]
      else noteFailure(w, s.id, !sent)
    }
    persist()
    emit()
    if (sent) log('love', `live annoncé dans ${sent} salon(s) · ${s.title || '-'}`, w.twitchLogin)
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

  /** Puts a Twitch failure on the alerts it stops, for the page and the Bot Hub card. */
  const markTwitch = (message: string): void => {
    const note = /^twitch-(auth|credentials|400|401|403)/.test(message) ? 'bh.err.twitchAuth' : 'bh.err.twitchDown'
    // What Discord refused is still true: Twitch failing on top does not hide it.
    for (const w of store.watches) if (w.enabled && !isSendError(w.lastError)) w.lastError = note
    persist()
    emit()
  }

  // --------------------------------------------------------------- poll loop
  const poll = async (): Promise<void> => {
    if (polling) return
    const active = store.watches.filter((w) => w.enabled && botRuns(store.botSwitches, w.botId))
    if (!active.length) return
    if (!store.twitch.clientId || !store.twitch.secretEnc) return
    polling = true
    try {
      const logins = Array.from(new Set(active.map((w) => w.twitchLogin.toLowerCase())))
      const live = await fetchStreams(logins)
      for (const w of active) {
        const s = live.get(w.twitchLogin.toLowerCase())
        // Helix answered: what was wrong with Twitch is over.
        if (w.lastError?.startsWith('bh.err.twitch')) w.lastError = null
        if (s) {
          // live now
          // Once per stream, even switched off and on; one that reached no channel is tried again.
          const retry = !w.live && store.failed?.[w.id]?.stream === s.id && store.failed[w.id].unsent
          if (w.lastStreamId !== s.id || retry) {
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
            w.live = true
            // still live: refresh light stats for the dashboard
            w.lastViewers = s.viewer_count
            w.lastTitle = s.title
            w.lastGame = s.game_name
          }
        } else {
          // The live is over: its failed announcement no longer matters.
          if (store.failed?.[w.id]) {
            delete store.failed[w.id]
            if (isSendError(w.lastError)) w.lastError = null
          }
          if (w.live) {
            w.live = false
            await sendOffline(w)
          }
        }
      }
      persist()
      emit()
    } catch (e) {
      markTwitch((e as Error).message)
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
      store.watches.some((w) => w.enabled && botRuns(store.botSwitches, w.botId)) && store.twitch.clientId && !!store.twitch.secretEnc
    if (!hasWork) return
    timer = setInterval(() => void poll(), Math.max(MIN_INTERVAL, store.checkIntervalSec) * 1000)
    void poll()
  }

  // --------------------------------------------------------------- handlers
  ipcMain.handle(TW.getState, () => state())

  ipcMain.handle(TW.addBot, async (_e, label: string, token: string) => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok && r.bot) {
      store.botPrefs[r.bot.id] = prefsDefaults()
      persist()
      log('ok', `bot ajouté : ${r.bot.botName ?? r.bot.label}`)
      if (store.keepOnline) acquireBot(r.bot.id)
      emit()
      return { ok: true, bot: publicBot(r.bot) }
    }
    return { ok: false, error: r.error }
  })

  ipcMain.handle(TW.removeBot, (_e, id: string) => {
    const botId = String(id)
    vaultRemoveBot(botId) // the listener above stops what this bot was doing
    return state()
  })

  ipcMain.handle(TW.setTwitchApp, async (_e, clientId: string, clientSecret: string | null) => {
    if (!encOk()) return { ok: false, error: 'encryption-unavailable' }
    store.twitch.clientId = (clientId ?? '').trim()
    // a blank field never wipes a secret this PC cannot read: it may be readable where it was sealed
    if (clientSecret !== null && (clientSecret.trim() || !isUnreadable(store.twitch.secretEnc))) {
      const s = clientSecret.trim()
      store.twitch.secretEnc = s ? encStr(s) : null
    }
    twToken = null
    persist()
    // Validate by requesting an app token.
    try {
      await twitchAppToken()
      for (const w of store.watches) if (w.lastError?.startsWith('bh.err.twitch')) w.lastError = null
      persist()
      log('ok', 'identifiants Twitch validés')
    } catch (e) {
      markTwitch((e as Error).message)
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
      id: TEST_STREAM,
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
    if (typeof presenceText === 'string') store.presenceText = presenceText.slice(0, 128)
    setKeepOnlineState(!!on)
    return state()
  })

  // ---- per-bot customization: presence, profile, guilds --------------------
  const botRef = (id: string): { id: string; label: string } | undefined => {
    const b = listBots().find((x) => x.id === id)
    return b ? { id: b.id, label: b.label } : undefined
  }

  ipcMain.handle(
    TW.setBotPresence,
    (
      _e,
      botId: string,
      presence: { status: TwBotStatus; activityType: TwBotActivityType; activityText: string; activityUrl: string }
    ) => {
      const b = botRef(botId)
      if (b) {
        const prefs = { ...prefsOf(botId) }
        prefs.status = presence.status
        prefs.activityType = presence.activityType
        prefs.activityText = (presence.activityText ?? '').slice(0, 128)
        prefs.activityUrl = (presence.activityUrl ?? '').slice(0, 512)
        store.botPrefs[botId] = prefs
        persist()
        if (store.keepOnline) {
          if (connected.has(botId)) {
            botHub.setPresence(botId, 'twitch', presenceOf(botId))
            flog.info(`présence mise à jour (${b.label}) : ${prefs.status} / ${prefs.activityType} ${prefs.activityText}`)
          } else {
            acquireBot(botId)
          }
        } else {
          flog.info(`présence enregistrée (${b.label}) mais "garder en ligne" est OFF, rien d'affiché`)
        }
        emit()
      }
      return state()
    }
  )

  ipcMain.handle(TW.setBotUsername, async (_e, botId: string, username: string) => {
    const b = botRef(botId)
    if (!b) return { ok: false, error: 'not-found' }
    const token = revealBot(botId)
    if (!token) return { ok: false, error: 'token-unreadable' }
    const name = (username ?? '').trim()
    if (name.length < 2 || name.length > 32) return { ok: false, error: 'bad-length' }
    flog.info(`changement de pseudo demandé (${b.label}) -> ${name}`)
    try {
      const r = await discord(token, '/users/@me', { method: 'PATCH', body: { username: name } })
      if (!r.ok) {
        const txt = await r.text()
        flog.error(`pseudo refusé (${b.label}) : ${r.status} ${txt.slice(0, 120)}`)
        return { ok: false, error: r.status === 429 ? 'rate-limited' : `http-${r.status}` }
      }
      const u = (await r.json()) as { username: string }
      updateBotProfile(botId, { botName: u.username })
      persist()
      log('ok', `pseudo changé : ${u.username}`)
      flog.info(`pseudo changé : ${u.username}`)
      emit()
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  // Read a picked image into a Discord-ready data URI (png/jpg/gif, max ~10MB).
  const pickImageDataUri = async (title: string): Promise<string | null> => {
    const win = getWindow()
    const opts = {
      title,
      properties: ['openFile' as const],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    const path = res.filePaths[0]
    if (statSync(path).size > 10 * 1024 * 1024) throw new Error('image-too-large')
    const ext = extname(path).toLowerCase().replace('.', '')
    const mime = ext === 'jpg' ? 'jpeg' : ext
    return `data:image/${mime};base64,${readFileSync(path).toString('base64')}`
  }

  const patchBotImage = async (
    botId: string,
    field: 'avatar' | 'banner',
    title: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const b = botRef(botId)
    if (!b) return { ok: false, error: 'not-found' }
    const token = revealBot(botId)
    if (!token) return { ok: false, error: 'token-unreadable' }
    try {
      const dataUri = await pickImageDataUri(title)
      if (!dataUri) return { ok: false, error: 'cancelled' }
      flog.info(`${field} : envoi en cours (${b.label})`)
      const r = await discord(token, '/users/@me', { method: 'PATCH', body: { [field]: dataUri } })
      if (!r.ok) {
        const txt = await r.text()
        flog.error(`${field} refusé (${b.label}) : ${r.status} ${txt.slice(0, 120)}`)
        return { ok: false, error: `http-${r.status}` }
      }
      const u = (await r.json()) as { id: string; avatar: string | null; banner: string | null }
      if (field === 'avatar') {
        if (u.avatar) {
          updateBotProfile(botId, {
            botAvatar: `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
          })
        }
      } else {
        const prefs = { ...prefsOf(botId) }
        prefs.botBanner = u.banner
          ? `https://cdn.discordapp.com/banners/${u.id}/${u.banner}.png?size=480`
          : prefs.botBanner
        store.botPrefs[botId] = prefs
      }
      persist()
      log('ok', field === 'avatar' ? 'avatar mis à jour' : 'bannière mise à jour')
      flog.info(field === 'avatar' ? 'avatar mis à jour' : 'bannière mise à jour')
      emit()
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }

  ipcMain.handle(TW.setBotAvatar, (_e, botId: string) =>
    patchBotImage(botId, 'avatar', 'Choisir un avatar')
  )
  ipcMain.handle(TW.setBotBanner, (_e, botId: string) =>
    patchBotImage(botId, 'banner', 'Choisir une bannière')
  )

  ipcMain.handle(TW.listBotGuilds, async (_e, botId: string): Promise<TwBotGuild[]> => {
    const token = revealBot(botId)
    if (!token) return []
    try {
      const r = await discord(token, '/users/@me/guilds?with_counts=false')
      if (!r.ok) return []
      const guilds = (await r.json()) as { id: string; name: string; icon: string | null; owner: boolean }[]
      return guilds.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=32` : null,
        owner: !!g.owner
      }))
    } catch {
      return []
    }
  })

  ipcMain.handle(TW.leaveBotGuild, async (_e, botId: string, guildId: string) => {
    const b = botRef(botId)
    if (!b) return { ok: false, error: 'not-found' }
    const token = revealBot(botId)
    if (!token) return { ok: false, error: 'token-unreadable' }
    try {
      const r = await discord(token, `/users/@me/guilds/${guildId}`, { method: 'DELETE' })
      if (!r.ok && r.status !== 404) {
        flog.error(`quitter serveur échoué (${b.label}) : ${r.status}`)
        return { ok: false, error: `http-${r.status}` }
      }
      log('ok', `bot a quitté un serveur (${b.label})`)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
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

  // ---- Phone Link bridge: shared bots' presence + name + keep-online --------
  twitchBridge = {
    list: (): { keepOnline: boolean; bots: LinkTwBot[] } => ({
      keepOnline: store.keepOnline,
      bots: listBots().map((b) => {
        const p = prefsOf(b.id)
        return {
          id: b.id,
          label: b.label,
          botName: b.botName,
          online: isOnline(b.id),
          status: p.status || 'online',
          activityType: p.activityType || 'WATCHING',
          activityText: p.activityText || '',
          activityUrl: p.activityUrl || ''
        }
      })
    }),
    setPresence: (botId, presence): boolean => {
      const b = botRef(botId)
      if (!b) return false
      const okStatus = (['online', 'idle', 'dnd', 'invisible'] as string[]).includes(presence.status)
      const okType = (['PLAYING', 'STREAMING', 'LISTENING', 'WATCHING', 'COMPETING'] as string[]).includes(presence.activityType)
      if (!okStatus || !okType) return false
      const prefs = { ...prefsOf(botId) }
      prefs.status = presence.status as TwBotStatus
      prefs.activityType = presence.activityType as TwBotActivityType
      prefs.activityText = (presence.activityText ?? '').slice(0, 128)
      prefs.activityUrl = (presence.activityUrl ?? '').slice(0, 512)
      store.botPrefs[botId] = prefs
      persist()
      if (store.keepOnline) {
        if (connected.has(botId)) botHub.setPresence(botId, 'twitch', presenceOf(botId))
        else acquireBot(botId)
      }
      emit()
      return true
    },
    setUsername: async (botId, name): Promise<{ ok: boolean; error?: string }> => {
      const b = botRef(botId)
      if (!b) return { ok: false, error: 'not-found' }
      const token = revealBot(botId)
      if (!token) return { ok: false, error: 'token-unreadable' }
      const nm = (name ?? '').trim()
      if (nm.length < 2 || nm.length > 32) return { ok: false, error: 'bad-length' }
      try {
        const r = await discord(token, '/users/@me', { method: 'PATCH', body: { username: nm } })
        if (!r.ok) return { ok: false, error: r.status === 429 ? 'rate-limited' : `http-${r.status}` }
        const u = (await r.json()) as { username: string }
        updateBotProfile(botId, { botName: u.username })
        persist()
        log('ok', `pseudo changé : ${u.username}`)
        emit()
        return { ok: true }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    },
    setKeepOnline: (on): void => setKeepOnlineState(on)
  }

  return () => {
    stopLoop()
    twitchBridge = null
    for (const id of Array.from(connected)) releaseBot(id)
    botRegistry.unregister('twitch')
    offRemoved()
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
    ipcMain.removeHandler(TW.setBotPresence)
    ipcMain.removeHandler(TW.setBotUsername)
    ipcMain.removeHandler(TW.setBotAvatar)
    ipcMain.removeHandler(TW.setBotBanner)
    ipcMain.removeHandler(TW.listBotGuilds)
    ipcMain.removeHandler(TW.leaveBotGuild)
    ipcMain.removeHandler(TW.clearLogs)
  }
}
