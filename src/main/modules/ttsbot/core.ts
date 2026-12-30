// The TTS bot itself, free of Electron: which bots listen, what gets queued, when
// they join and leave a voice channel, and their slash commands. Message text stays
// in memory and is never written to a log or a file.
import { Readable } from 'node:stream'
import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  NetworkingStatusCode,
  VoiceConnectionDisconnectReason,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  type AudioPlayer,
  type DiscordGatewayAdapterLibraryMethods,
  type VoiceConnection
} from '@discordjs/voice'
import {
  TTS_MAX_PER_MEMBER,
  TTS_MAX_QUEUE,
  type TtsControl,
  type TtsProblem,
  type TtsProblemCode,
  type TtsProfile,
  type TtsQueueItem,
  type TtsSession,
  type TtsSources,
  type TtsVoice,
  type TtsWord
} from '../../../shared/ttsbot'
import type { BotCommand, BotHandlers, BotLink, BotMessage, BotVoiceState } from '../../bots/hub'
import { shape, toOpusFrames } from './audio'
import { commandDefs, helpDefs, helpName, helpText, nextStep, replyText, type Reply, type Usage } from './commands'
import { onlineVoices, type TtsEngines } from './engines'
import { defaultCode, languageName, languageOf, plain } from '../../../shared/ttsLanguages'
import { pronounce } from './pronunciation'
import { engineOf, isLockedVoice, needsSpokenNotice } from '../../../shared/ttsCatalogue'
import { announcement, spokenText, withName } from './text'
import { botRuns, type BotSwitches } from '../../../shared/botmodules'

export const CONSUMER = 'ttsbot'
/** Portal switches as GET /applications/@me reports them (full or limited). */
const HAS_CONTENT = (1 << 18) | (1 << 19)
const HAS_MEMBERS = (1 << 14) | (1 << 15)
const HAS_PRESENCE = (1 << 12) | (1 << 13)
const GUILD_MEMBERS = 1 << 1
const GUILD_PRESENCES = 1 << 8
/** Older messages are not read once an outage is over. */
const STALE_MS = 2 * 60_000
/** How long Discord has to move the voice state to the new gateway session. */
const CLAIM_MS = 4000
/** Longest an answer waits to hear whether the command is still ours. */
const CHECK_MS = 500
/** How long one look at the command list serves the keystrokes of an autocomplete. */
const TYPING_MS = 30_000
/** How long the answer to a join may follow the echo of an earlier, unanswered one. */
const ECHO_MS = 3000
/** Longest wait between two checks of the intents while Discord does not answer. */
const MAX_RECHECK_MS = 15 * 60_000
/** Reconnections in one minute before the bot gives up on a channel. */
const MAX_DROPS = 5
const GUILDS = 1 << 0
const GUILD_VOICE_STATES = 1 << 7
const GUILD_MESSAGES = 1 << 9
const MESSAGE_CONTENT = 1 << 15

/** An emoji alone, or for a French local voice no Latin letter nor digit. */
const onlineAlone = (say: string, voice: string): boolean =>
  !/[\p{L}\p{N}]/u.test(say) || (voice.startsWith('n:') && !/[\p{Script=Latin}\p{N}]/u.test(say))

const VIEW = 1n << 10n
const CONNECT = 1n << 20n
const SPEAK = 1n << 21n
const ADMIN = 1n << 3n
const MOVE_MEMBERS = 1n << 24n

/** A language, and maybe one precise voice of it. */
export interface MemberVoice {
  lang: string
  voice?: string
}

export interface TtsStore {
  running: boolean
  /** The Bot Hub switches, one per bot. */
  botSwitches?: BotSwitches
  profiles: TtsProfile[]
  /** `guildId:userId` → what the member chose with /tts-voice. */
  memberVoices: Record<string, MemberVoice>
  /** Engine id → when its licence was accepted. */
  licences?: Record<string, string>
  /** `botId:guildId` → command name → id, for the commands this module created. */
  commands: Record<string, Record<string, string>>
  /** `botId:guildId` → command name → what was sent, to recognise it later. */
  prints: Record<string, Record<string, string>>
  /** botId → the bot's own pronunciation list. */
  words: Record<string, TtsWord[]>
}

export const emptyTtsStore = (): TtsStore => ({ running: false, profiles: [], memberVoices: {}, commands: {}, prints: {}, words: {} })

export interface HubLike {
  acquire(botId: string, consumer: string, token: string, intents: number, handlers: BotHandlers): void
  release(botId: string, consumer: string): void
  statusOf(botId: string): { link: BotLink; detail: string | null }
  selfOf(botId: string): { id: string } | null
  guildsOf(botId: string): { id: string }[]
  voiceStatesOf(botId: string, guildId: string): ReadonlyMap<string, { channelId: string; bot: boolean | null }>
  sendGateway(botId: string, payload: Record<string, unknown>): boolean
  voiceKnown(botId: string, guildId: string): boolean
  intentsOf(botId: string): number
  verify(botId: string): Promise<boolean>
  hold(botId: string): () => void
}

export interface CoreDeps {
  hub: HubLike
  token: (botId: string) => string | null
  fetch: typeof fetch
  engines: TtsEngines
  store: () => TtsStore
  save: () => void
  changed: () => void
  log: (level: 'ok' | 'info' | 'warn' | 'error', text: string) => void
  apiBase?: string
  /** How long an empty voice channel is waited on, for someone reconnecting. */
  graceMs?: number
  joinTimeoutMs?: number
  /** How long a lost gateway is waited on before the voice sessions are dropped. */
  offlineMs?: number
  /** How often a missing Message Content Intent is looked at again. */
  recheckMs?: number
  /** Quiet time before arrivals and departures are said. */
  announceMs?: number
}

/** Said before the first message someone hears from a voice that must announce itself. */
const NOTICE = 'Voix générée par ordinateur.'

interface Item extends TtsQueueItem {
  say: string
  voice: string
  lang: string
  userId: string
  /** When it was asked for: too old after an outage, it is not read. */
  at: number
  frames?: Buffer[]
  /** Stops the voice being computed for it. */
  halt?: AbortController
  /** What a local voice is given, when it differs. */
  sayLocal?: string
  /** "Say the name" was on when it was asked for. */
  sayName?: boolean
  /** Whether the voice computed in `frames` says the name. */
  named?: boolean
  /** Times the encrypted connection failed this message. */
  tries: number
  /** Those this reading tells that the voice is computer-generated. */
  informs?: string[]
  /** Set on an announcement: what it says, checked again before it is heard. */
  about?: { channelId: string; joined: string[]; left: string[] }
}

interface Session {
  /** Who has been told, since the bot arrived, that the voice is computer-generated. */
  told: Set<string>
  key: string
  botId: string
  guildId: string
  channelId: string
  channelName: string
  conn: VoiceConnection
  player: AudioPlayer
  queue: Item[]
  current: Item | null
  /** Who wrote the last message heard to the end in this channel. */
  heard?: string
  leaving: ReturnType<typeof setTimeout> | null
  watchdog: ReturnType<typeof setTimeout> | null
  gone: boolean
  /** When the connection last fell from ready, to stop an endless reconnect. */
  drops: number[]
  /** The gateway is gone: nothing is decided until the server is known again. */
  away: boolean
  /** Discord has answered our last join. */
  answered: boolean
  /** A departure told by Discord, waiting to see whether it was only an old echo. */
  ousted: ReturnType<typeof setTimeout> | null
  /** The voice session our voice state belongs to, and those from before an outage. */
  voiceSession: string
  stale: Set<string>
  /** The humans here, as far as what was announced goes. */
  known: Set<string>
  /** The change waiting to be announced, since when, and whether its time has come. */
  sig: string
  since: number
  timer: ReturnType<typeof setTimeout> | null
  due: boolean
}

type Command = { id: string; name: string; description: string; type?: number; options?: { name?: unknown }[] }

/** What tells a command apart: another tool rewriting it keeps its id, not this. */
const printOf = (c: { description: string; options?: { name?: unknown }[] }): string =>
  JSON.stringify([c.description, (c.options ?? []).map((o) => o.name)])

/** See `own` in createTtsCore. */
interface Own {
  present: boolean
  asked: boolean
  leaves: number
  doubt: number
}

interface GuildInfo {
  at: number
  channels: { id: string; name: string; type: number; user_limit?: number; permission_overwrites?: Overwrite[] }[]
  roles: { id: string; name: string; permissions: string }[]
  ownerId: string
  myRoles: string[]
  afkId: string | null
}

interface Overwrite {
  id: string
  type: number
  allow: string
  deny: string
}

export interface Request {
  userId: string
  name: string
  raw: string
  channelId: string
  source: keyof TtsSources
  mentionNames?: Record<string, string>
}

export function permissionsIn(info: Omit<GuildInfo, 'at'>, guildId: string, selfId: string, channelId: string): bigint {
  const all = ~0n
  if (info.ownerId === selfId) return all
  let perms = 0n
  for (const r of info.roles) if (r.id === guildId || info.myRoles.includes(r.id)) perms |= BigInt(r.permissions)
  if (perms & ADMIN) return all
  const ow = info.channels.find((c) => c.id === channelId)?.permission_overwrites ?? []
  const apply = (deny: bigint, allow: bigint): void => {
    perms = (perms & ~deny) | allow
  }
  const everyone = ow.find((o) => o.id === guildId)
  if (everyone) apply(BigInt(everyone.deny), BigInt(everyone.allow))
  let deny = 0n
  let allow = 0n
  for (const o of ow) {
    if (o.type === 0 && o.id !== guildId && info.myRoles.includes(o.id)) {
      deny |= BigInt(o.deny)
      allow |= BigInt(o.allow)
    }
  }
  apply(deny, allow)
  const mine = ow.find((o) => o.type === 1 && o.id === selfId)
  if (mine) apply(BigInt(mine.deny), BigInt(mine.allow))
  return perms
}

export function createTtsCore(deps: CoreDeps) {
  const api = deps.apiBase ?? 'https://discord.com/api/v10'
  const graceMs = deps.graceMs ?? 5000
  const joinTimeout = deps.joinTimeoutMs ?? 15_000
  const offlineMs = deps.offlineMs ?? 90_000
  const recheckMs = deps.recheckMs ?? 60_000
  const announceMs = deps.announceMs ?? 4000
  /** `guildId:userId` → the name last seen in a voice state. */
  const nicknames = new Map<string, string>()
  const sessions = new Map<string, Session>()
  const acquired = new Set<string>()
  const adapters = new Map<string, DiscordGatewayAdapterLibraryMethods>()
  const guildCache = new Map<string, GuildInfo>()
  const chains = new Map<string, Promise<unknown>>()
  const synced = new Map<string, string>()
  const problems = new Map<string, TtsProblem>()
  /**
   * Told to leave: no coming back on its own. After /leave ('leave') a plain
   * message does not call the bot either; after a kick or the app it may.
   */
  const dismissed = new Map<string, 'leave' | 'forced'>()
  /** Where the followed members are, and in which order they got there. */
  const arrivals = new Map<string, Map<string, { channelId: string; seq: number }>>()
  /** Channels that turned a followed member's call down, until that member moves again. */
  const blocked = new Set<string>()
  /**
   * What our own voice requests leave behind, per server: whether Discord has us
   * in a channel, whether a join awaits its answer, how many departures it has yet
   * to echo, and how many were sent before knowing (`doubt`): those are echoed
   * only if the join was honoured.
   */
  const own = new Map<string, Own>()
  let arrivalSeq = 0
  const knownBots = new Set<string>()
  /** Whether each bot's Message Content Intent is enabled in the portal. */
  const content = new Map<string, boolean>()
  const checking = new Set<string>()
  /** Intent checks Discord left unanswered in a row. */
  const unanswered = new Map<string, number>()
  const offline = new Map<string, ReturnType<typeof setTimeout>>()
  const rechecks = new Map<string, ReturnType<typeof setTimeout>>()
  let messageSeq = 0
  let closed = false

  const keyOf = (botId: string, guildId: string): string => `${botId}:${guildId}`
  const profileOf = (botId: string, guildId: string): TtsProfile | undefined => {
    const st = deps.store()
    return st.running && botRuns(st.botSwitches, botId)
      ? st.profiles.find((p) => p.enabled && p.botId === botId && p.guildId === guildId)
      : undefined
  }

  const problem = (botId: string, guildId: string, code: TtsProblemCode, detail?: string): void => {
    problems.set(`${botId}:${guildId}:${code}`, { botId, guildId, code, detail, at: Date.now() })
    deps.log('warn', `${code} (bot ${botId}, serveur ${guildId || '-'}${detail ? `, salon ${detail}` : ''})`)
    deps.changed()
  }
  const clearProblems = (botId: string, guildId: string, ...codes: TtsProblemCode[]): void => {
    for (const code of codes) problems.delete(`${botId}:${guildId}:${code}`)
  }

  /** Runs jobs of one key one after the other. */
  const serial = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const next = (chains.get(key) ?? Promise.resolve()).then(job, job)
    chains.set(key, next.catch(() => {}))
    return next
  }

  // ------------------------------------------------------------------- REST
  const rest = async (botId: string, path: string, method = 'GET', body?: unknown, auth = true): Promise<Response> => {
    const token = deps.token(botId)
    if (auth && !token) throw new Error('no-token')
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (auth) headers['Authorization'] = `Bot ${token}`
    const init = { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000) }
    let r = await deps.fetch(`${api}${path}`, init)
    if (r.status === 429) {
      const wait = Number(r.headers.get('retry-after') ?? '1')
      await new Promise((res) => setTimeout(res, Math.min(10, wait || 1) * 1000))
      r = await deps.fetch(`${api}${path}`, { ...init, signal: AbortSignal.timeout(10_000) })
    }
    return r
  }

  const json = async <T>(botId: string, path: string): Promise<T> => {
    const r = await rest(botId, path)
    if (!r.ok) throw new Error(`http-${r.status}`)
    return (await r.json()) as T
  }

  const guildInfo = async (botId: string, guildId: string, maxAge = 30_000): Promise<GuildInfo> => {
    const key = keyOf(botId, guildId)
    const hit = guildCache.get(key)
    if (hit && Date.now() - hit.at < maxAge) return hit
    const selfId = deps.hub.selfOf(botId)?.id ?? '@me'
    const [guild, channels, me] = await Promise.all([
      json<{ roles: GuildInfo['roles']; owner_id: string; afk_channel_id?: string | null }>(botId, `/guilds/${guildId}`),
      json<GuildInfo['channels']>(botId, `/guilds/${guildId}/channels`),
      json<{ roles: string[] }>(botId, `/guilds/${guildId}/members/${selfId}`)
    ])
    const info: GuildInfo = { at: Date.now(), channels, roles: guild.roles, ownerId: guild.owner_id, myRoles: me.roles, afkId: guild.afk_channel_id ?? null }
    guildCache.set(key, info)
    return info
  }

  // ------------------------------------------------------------------ voices
  const voices = async (online = true): Promise<TtsVoice[]> => [
    ...(online ? onlineVoices() : []),
    ...(await deps.engines.systemVoices()),
    ...deps.engines.localVoices()
  ]

  /** The voice and its language a member is read with. */
  const voiceOf = async (profile: TtsProfile, userId: string): Promise<{ voice: string; lang: string }> => {
    const saved = deps.store().memberVoices[`${profile.guildId}:${userId}`]
    // An old or hand-written choice of a locked voice counts for nothing.
    const choice = isLockedVoice(saved?.voice) ? undefined : saved
    // Without the online voice, a member who only chose French keeps the server's local French voice.
    const kept = !profile.online && choice?.lang === 'fr' && engineOf(profile.voice) !== 'default'
    const voice = choice ? (choice.voice ?? (kept ? profile.voice : `g:${defaultCode(choice.lang)}`)) : profile.voice
    if (voice.startsWith('g:')) return { voice, lang: voice.slice(2) }
    if (voice.startsWith('n:')) return { voice, lang: 'fr-FR' }
    const lang = (await deps.engines.systemVoices()).find((v) => v.id === voice)?.lang ?? choice?.lang ?? 'fr'
    return { voice, lang }
  }

  // ----------------------------------------------------------------- sessions
  const humans = (s: Session): number => listeners(s).length

  const listeners = (s: Session): string[] => {
    const selfId = deps.hub.selfOf(s.botId)?.id
    const found: string[] = []
    for (const [userId, v] of deps.hub.voiceStatesOf(s.botId, s.guildId)) {
      if (v.channelId === s.channelId && userId !== selfId && !(v.bot ?? knownBots.has(userId))) found.push(userId)
    }
    return found
  }

  // ------------------------------------------------------------ announcements
  const hush = (s: Session): void => {
    if (s.timer) clearTimeout(s.timer)
    s.timer = null
    s.due = false
    s.sig = ''
  }

  /** Whoever is here now is taken as known: nothing is said about them. */
  const rebase = (s: Session): void => {
    hush(s)
    s.known = new Set(listeners(s))
    s.queue = s.queue.filter((i) => !i.about)
  }

  const changes = (s: Session): { channelId: string; joined: string[]; left: string[] } => {
    const now = new Set(listeners(s))
    return {
      channelId: s.channelId,
      joined: [...now].filter((id) => !s.known.has(id)),
      left: [...s.known].filter((id) => !now.has(id) && !knownBots.has(id))
    }
  }

  /** Waits for the comings and goings to settle, but not for ever. */
  const note = (s: Session): void => {
    if (s.gone || s.away) return
    if (!profileOf(s.botId, s.guildId)?.announce) return rebase(s)
    // Nobody to tell: the bot is about to leave, or someone is coming back.
    if (!humans(s)) return hush(s)
    const { joined, left } = changes(s)
    if (!joined.length && !left.length) return hush(s)
    const sig = `${joined.sort()}/${left.sort()}`
    if (sig === s.sig && s.timer) return
    if (!s.timer) s.since = Date.now()
    else clearTimeout(s.timer)
    s.sig = sig
    s.timer = setTimeout(
      () => {
        s.timer = null
        s.due = true
        void pump(s)
      },
      Math.max(0, Math.min(announceMs, s.since + announceMs * 2.5 - Date.now()))
    )
  }

  /** The announcement owed right now, ahead of the queue. It never takes a place in it. */
  const announce = (s: Session): Item | undefined => {
    s.due = false
    const profile = profileOf(s.botId, s.guildId)
    if (!profile?.announce || !humans(s)) return
    const about = changes(s)
    if (!about.joined.length && !about.left.length) return
    for (const id of about.joined) s.known.add(id)
    for (const id of about.left) s.known.delete(id)
    return {
      id: String(++messageSeq), name: '', text: '', source: 'voiceChat', say: '', voice: profile.voice,
      lang: '', userId: '', at: Date.now(), tries: 0, about
    }
  }

  /** Still true? If not it is taken back, and what remains true is waited on again. */
  const holds = (s: Session, { channelId, joined, left }: NonNullable<Item['about']>): boolean => {
    if (channelId !== s.channelId) return false
    const now = new Set(listeners(s))
    if (now.size && joined.every((id) => now.has(id)) && left.every((id) => !now.has(id))) return true
    for (const id of joined) s.known.delete(id)
    for (const id of left) s.known.add(id)
    note(s)
    return false
  }

  /** Forgets the outage timer of a bot once none of its sessions is waiting. */
  const endOutage = (botId: string): void => {
    if (Array.from(sessions.values()).some((x) => x.away && x.botId === botId)) return
    clearTimeout(offline.get(botId))
    offline.delete(botId)
  }

  const ownOf = (key: string): Own => {
    let o = own.get(key)
    if (!o) own.set(key, (o = { present: false, asked: false, leaves: 0, doubt: 0 }))
    return o
  }

  /** Every voice request goes out here, so that the echo of a departure is known. */
  const sendVoice = (botId: string, key: string, payload: Record<string, unknown>): boolean => {
    if (!deps.hub.sendGateway(botId, payload)) return false
    const o = ownOf(key)
    const joining = !!(payload['d'] as Record<string, unknown>)['channel_id']
    const s = sessions.get(key)
    if (joining && s) s.answered = false
    // Only Discord's answer puts us in a channel (`present`).
    if (!joining) {
      if (o.present) o.leaves++
      else if (o.asked) o.doubt++
      o.present = false
    }
    o.asked = joining
    return true
  }

  /** The message being read or computed is given up, and so is its computing. */
  const drop = (s: Session): void => {
    s.current?.halt?.abort()
    s.current = null
  }

  const destroy = (s: Session): void => {
    if (s.gone) return
    s.gone = true
    hush(s)
    if (s.leaving) clearTimeout(s.leaving)
    if (s.watchdog) clearTimeout(s.watchdog)
    if (s.ousted) clearTimeout(s.ousted)
    s.queue = []
    drop(s)
    sessions.delete(s.key)
    endOutage(s.botId)
    s.player.stop(true)
    if (s.conn.state.status !== VoiceConnectionStatus.Destroyed) s.conn.destroy()
    deps.changed()
  }

  const lose = (s: Session, code: TtsProblemCode): void => {
    if (s.gone) return
    blocked.add(`${s.key}:${s.channelId}`)
    const o = ownOf(s.key)
    // A join refused without a word: nothing to wait for, and leaving it is not echoed.
    o.leaves = 0
    if (!s.answered) o.present = o.asked = false
    problem(s.botId, s.guildId, code, s.channelName)
    destroy(s)
  }

  /** A departure someone asked for. */
  const dismiss = (s: Session, how: 'leave' | 'forced' = 'forced'): void => {
    dismissed.set(s.key, how)
    destroy(s)
  }

  /** Why the bot cannot read in a channel, or null when it can. */
  const obstacle = (info: GuildInfo, botId: string, guildId: string, channelId: string): TtsProblemCode | null => {
    const channel = info.channels.find((c) => c.id === channelId)
    if (channel?.type === 13) return 'stage'
    if (info.afkId === channelId) return 'afk'
    const selfId = deps.hub.selfOf(botId)?.id ?? ''
    const perms = permissionsIn(info, guildId, selfId, channelId)
    if (!(perms & VIEW)) return 'no-view'
    if (!(perms & CONNECT)) return 'no-connect'
    if (!(perms & SPEAK)) return 'no-speak'
    if (channel?.user_limit && !(perms & MOVE_MEMBERS)) {
      let n = 0
      for (const [userId, v] of deps.hub.voiceStatesOf(botId, guildId)) if (v.channelId === channelId && userId !== selfId) n++
      if (n >= channel.user_limit) return 'full'
    }
    return null
  }

  /** One voice state update: the bot changes channel without leaving in between. */
  const move = (s: Session, channelId: string, channelName: string): void => {
    s.channelId = channelId
    s.channelName = channelName
    s.drops = [] // a move asked for is not a failure
    s.heard = undefined
    rebase(s)
    if (s.away) return
    s.conn.rejoin({ channelId, selfDeaf: true, selfMute: false })
    deps.changed()
  }

  /*
   * One rule for the three states:
   * - A session is the channel the bot is wanted in. It ends on a departure asked
   *   for (/leave, a kick told by the gateway, the module) or, seen through a
   *   working gateway, on a channel with no human or one that refuses the bot.
   * - Without the gateway nothing is decided, for however long.
   * - The voice connection is disposable: once the gateway is back it is kept if
   *   it still holds, else rebuilt. Silence from Discord proves nothing until a
   *   heartbeat shows the gateway is alive.
   */
  /** The library retries on its own; this bounds how long it may stay unready. */
  const watch = (s: Session): void => {
    if (s.watchdog || s.gone) return
    s.watchdog = setTimeout(() => {
      s.watchdog = null
      if (s.answered) return lose(s, 'join-failed')
      void deps.hub.verify(s.botId).then((alive) => {
        if (alive && !s.gone && !s.away && s.conn.state.status !== VoiceConnectionStatus.Ready) lose(s, 'join-failed')
      })
    }, joinTimeout)
  }

  /**
   * Whether what is sent now can be heard: connected, and when the call is
   * encrypted end to end (DAVE) the group key is in place. The library sends
   * frames in the clear until then, and listeners drop them.
   */
  const secure = (s: Session, starting: boolean): boolean => {
    const state = s.conn.state
    if (state.status !== VoiceConnectionStatus.Ready) return false
    const net = state.networking.state
    if (net.code !== NetworkingStatusCode.Ready) return false
    const dave = net.dave
    if (!dave || dave.protocolVersion === 0) return true
    if (!dave.session?.ready || dave.reinitializing) return false
    // Private in the library's types: a change of members not yet in force for everyone.
    return !starting || (dave as unknown as { pendingTransitions: Map<number, number> }).pendingTransitions.size === 0
  }

  const connect = (s: Session): void => {
    const { key, botId, guildId } = s
    const conn = joinVoiceChannel({
      channelId: s.channelId,
      guildId,
      group: botId,
      selfDeaf: true,
      selfMute: false,
      adapterCreator: (methods) => {
        adapters.set(key, methods)
        return {
          sendPayload: (p) => sendVoice(botId, key, p as Record<string, unknown>),
          destroy: () => {
            if (adapters.get(key) === methods) adapters.delete(key)
          }
        }
      }
    })
    s.conn = conn
    conn.subscribe(s.player)
    conn.on('error', () => deps.log('warn', `erreur vocale (bot ${botId})`))
    let replacing = false
    /**
     * A resumed voice session loses the encryption messages sent meanwhile and
     * stays mute, so a failed connection is always replaced by a new one. Later:
     * the library is still working on it while it reports a change.
     */
    const replace = (): void => {
      if (replacing) return
      replacing = true
      s.drops = [...s.drops.filter((at) => Date.now() - at < 60_000), Date.now()]
      const n = s.drops.length
      setImmediate(() => {
        if (s.gone || s.away || s.conn !== conn) return
        if (n > MAX_DROPS) return lose(s, 'voice-lost')
        // Closed at once, so that the library stops retrying on its own.
        if (conn.state.status !== VoiceConnectionStatus.Destroyed) conn.destroy()
        setTimeout(() => {
          if (!s.gone && !s.away && s.conn === conn) fresh(s)
        }, (n - 1) * 500)
      })
    }
    conn.on('stateChange', (_old, now) => {
      if (s.gone || s.conn !== conn) return
      if (now.status === VoiceConnectionStatus.Ready) {
        if (s.watchdog) clearTimeout(s.watchdog)
        s.watchdog = null
        clearProblems(botId, guildId, 'join-failed', 'voice-lost', 'gateway-lost')
        deps.changed()
        return
      }
      if (s.away || now.status === VoiceConnectionStatus.Destroyed) return
      watch(s)
      if (now.status === VoiceConnectionStatus.Disconnected) {
        if (now.reason === VoiceConnectionDisconnectReason.WebSocketClose && now.closeCode === 4014) {
          // Moved or removed: a move brings a new voice server within seconds, a
          // kick is told by the gateway. Neither, on a live gateway: rejoin.
          entersState(conn, VoiceConnectionStatus.Connecting, 5000).catch(async () => {
            if (s.gone || s.away || s.conn !== conn) return
            if ((await deps.hub.verify(botId)) && conn.state.status === VoiceConnectionStatus.Disconnected) replace()
          })
        } else replace()
      } else if (now.status === VoiceConnectionStatus.Signalling) replace()
      else if (now.status === VoiceConnectionStatus.Connecting && now.networking.state.code === NetworkingStatusCode.Resuming) replace()
    })
    watch(s)
  }

  /** Leaves and joins again: a new voice session and a new encryption group. */
  const fresh = (s: Session): void => {
    const old = s.conn
    if (old.state.status !== VoiceConnectionStatus.Destroyed) old.destroy()
    connect(s)
    deps.changed()
  }

  const join = (botId: string, guildId: string, channelId: string, channelName: string): Session => {
    const key = keyOf(botId, guildId)
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause, maxMissedFrames: 250 } })
    const s = {
      key, botId, guildId, channelId, channelName, player,
      queue: [], current: null, leaving: null, watchdog: null, gone: false, drops: [], away: false, answered: false, ousted: null,
      voiceSession: '', stale: new Set<string>(), told: new Set<string>(), sig: '', since: 0, timer: null, due: false
    } as unknown as Session
    s.known = new Set(listeners(s))
    sessions.set(key, s)
    player.on('error', () => problem(botId, guildId, 'synth-failed'))
    connect(s)
    return s
  }

  // ------------------------------------------------------------------ gateway
  /** The sessions wait for the gateway; a long wait is only told. */
  const goAway = (botId: string): void => {
    // Echoes of the lost gateway session will never arrive.
    for (const [key, o] of own) if (key.startsWith(`${botId}:`)) o.leaves = o.doubt = 0
    for (const s of sessions.values()) {
      if (s.botId !== botId || s.away) continue
      s.away = true
      hush(s)
      if (s.voiceSession) s.stale.add(s.voiceSession)
      if (s.watchdog) clearTimeout(s.watchdog)
      if (s.leaving) clearTimeout(s.leaving)
      if (s.ousted) clearTimeout(s.ousted)
      s.watchdog = s.leaving = s.ousted = null
    }
    if (offline.has(botId) || !Array.from(sessions.values()).some((s) => s.away && s.botId === botId)) return
    offline.set(
      botId,
      setTimeout(() => {
        for (const s of sessions.values()) {
          if (s.botId === botId && s.away) problem(botId, s.guildId, 'gateway-lost', s.channelName)
        }
      }, offlineMs)
    )
  }

  /**
   * After an outage the voice state still belongs to the old gateway session,
   * whose end Discord announces like a kick. The same join, sent again without
   * leaving, hands it to the current one; rejoin if Discord does not answer.
   */
  const claim = (s: Session): void => {
    const conn = s.conn
    conn.rejoin({ channelId: s.channelId, selfDeaf: true, selfMute: false })
    setTimeout(() => {
      if (!s.gone && !s.away && s.conn === conn && s.stale.has(s.voiceSession)) fresh(s)
    }, CLAIM_MS)
  }

  /** The server is known again: keep what still holds, unless nobody is left. */
  const resume = (s: Session): void => {
    s.away = false
    s.drops = []
    endOutage(s.botId)
    clearProblems(s.botId, s.guildId, 'gateway-lost')
    const old = (i: Item): boolean => Date.now() - i.at > STALE_MS
    s.queue = s.queue.filter((i) => !old(i))
    if (s.current && old(s.current)) {
      drop(s)
      s.player.stop(true)
    }
    if (!profileOf(s.botId, s.guildId)) return destroy(s)
    const mine = deps.hub.voiceStatesOf(s.botId, s.guildId).get(deps.hub.selfOf(s.botId)?.id ?? '')
    const moved = !!mine && mine.channelId !== s.channelId
    Object.assign(ownOf(s.key), { present: !!mine, asked: false })
    if (moved) {
      s.channelId = mine.channelId
      s.channelName = guildCache.get(s.key)?.channels.find((c) => c.id === mine.channelId)?.name ?? mine.channelId
    }
    if (!humans(s)) return destroy(s)
    if (!mine || moved) s.heard = undefined
    rebase(s)
    if (!mine || moved || s.conn.state.status !== VoiceConnectionStatus.Ready) fresh(s)
    else if (s.stale.has(s.voiceSession)) claim(s)
    deps.changed()
    void pump(s)
  }

  // ----------------------------------------------------- staying and following
  /** The followed members in voice, the first to arrive first. */
  const calls = (botId: string, guildId: string): { userId: string; channelId: string; seq: number }[] => {
    const key = keyOf(botId, guildId)
    const profile = profileOf(botId, guildId)
    if (!profile?.follow) {
      arrivals.delete(key)
      return []
    }
    const wanted = new Set(profile.followed.map((m) => m.id))
    const seen = arrivals.get(key) ?? new Map<string, { channelId: string; seq: number }>()
    arrivals.set(key, seen)
    const states = deps.hub.voiceStatesOf(botId, guildId)
    for (const userId of seen.keys()) if (!wanted.has(userId) || !states.has(userId)) seen.delete(userId)
    for (const [userId, v] of states) {
      if (!wanted.has(userId)) continue
      const before = seen.get(userId)
      if (before?.channelId === v.channelId) continue
      if (before) blocked.delete(`${key}:${before.channelId}`)
      blocked.delete(`${key}:${v.channelId}`)
      seen.set(userId, { channelId: v.channelId, seq: ++arrivalSeq })
    }
    return Array.from(seen, ([userId, a]) => ({ userId, ...a })).sort((a, b) => a.seq - b.seq)
  }

  /** Joins (or moves to) the first followed member who is somewhere the bot can read. */
  const follow = (botId: string, guildId: string): Promise<boolean> =>
    serial(`q:${keyOf(botId, guildId)}`, async (): Promise<boolean> => {
      const key = keyOf(botId, guildId)
      const waiting = calls(botId, guildId)
      if (!waiting.length || dismissed.has(key)) return false
      let info: GuildInfo
      try {
        info = await guildInfo(botId, guildId, 5000)
      } catch {
        return false
      }
      for (const call of waiting) {
        const s = sessions.get(key)
        if (closed || dismissed.has(key) || !profileOf(botId, guildId)?.follow) return false
        if (s && humans(s)) return false
        if (deps.hub.voiceStatesOf(botId, guildId).get(call.userId)?.channelId !== call.channelId) continue
        if (blocked.has(`${key}:${call.channelId}`)) continue
        const name = info.channels.find((c) => c.id === call.channelId)?.name ?? call.channelId
        const why = obstacle(info, botId, guildId, call.channelId)
        if (why) {
          blocked.add(`${key}:${call.channelId}`)
          problem(botId, guildId, why, name)
          continue
        }
        if (!s) join(botId, guildId, call.channelId, name)
        else if (s.channelId !== call.channelId) move(s, call.channelId, name)
        deps.changed()
        return true
      }
      return false
    })

  /** Leaves only once no human has been in the channel for a few seconds. */
  const stayOrLeave = (s: Session): void => {
    if (humans(s)) {
      if (s.leaving) clearTimeout(s.leaving)
      s.leaving = null
      return
    }
    s.leaving ??= setTimeout(() => {
      s.leaving = null
      if (s.gone || s.away || humans(s)) return
      void follow(s.botId, s.guildId).then((moved) => {
        if (!moved && !s.gone && !humans(s)) destroy(s)
      })
    }, graceMs)
  }

  /** Waits until the message can be heard; time spent without a gateway does not count. */
  const untilSecure = async (s: Session, stale: () => boolean): Promise<boolean> => {
    let waited = 0
    while (!stale() && !secure(s, true)) {
      if (waited >= joinTimeout) return false
      await new Promise((res) => setTimeout(res, 50))
      if (!s.away && s.answered) waited += 50
    }
    return true
  }

  const pump = async (s: Session): Promise<void> => {
    if (s.gone || s.current) return
    const item = (s.due ? announce(s) : undefined) ?? s.queue.shift()
    if (!item) {
      deps.changed()
      return
    }
    s.current = item
    deps.changed()
    const stale = (): boolean => s.gone || s.current !== item
    try {
      const profile = profileOf(s.botId, s.guildId)
      if (!profile) return destroy(s)
      if (item.about && !item.say) {
        const { lang } = await voiceOf(profile, '')
        if (stale()) return
        const spoken = (ids: string[]): string[] => ids.map((id) => nicknames.get(`${s.guildId}:${id}`) ?? '')
        item.lang = lang
        item.name = lang.toLowerCase().startsWith('fr') ? 'Annonce' : 'Announcement'
        item.say = item.text = announcement(spoken(item.about.joined), spoken(item.about.left), lang)
      }
      // Decided now, not when queued: only what was heard counts.
      const needsName = (): boolean => !!item.sayName && s.heard !== item.userId
      const named = needsName()
      if (!item.frames || item.named !== named) {
        const text = (say: string): string => (named ? withName(item.name, say, item.lang) : say)
        item.halt = new AbortController()
        const heard = needsSpokenNotice(item.voice) ? listeners(s) : []
        let pcm: Awaited<ReturnType<TtsEngines['synthesize']>>
        if (!item.about && onlineAlone(item.say, item.voice)) {
          const read = profile.online ? await deps.engines.onlineOnly(text(item.say), item.voice) : null
          if (!read) return
          pcm = { ...read, fallback: false }
        } else {
          pcm = await deps.engines.synthesize(
            text(item.say),
            item.voice,
            profile.online,
            profile.voice,
            item.halt.signal,
            item.sayLocal === undefined ? undefined : text(item.sayLocal),
            heard.some((id) => !s.told.has(id)) ? NOTICE : undefined
          )
        }
        if (!pcm.samples.length) return
        // Told only when the voice that announces itself is the one that spoke.
        item.informs = pcm.noticed ? heard : undefined
        if (stale()) return
        // Another language than asked: said in the journal, the choice is kept.
        if (pcm.reason) problem(s.botId, s.guildId, pcm.reason)
        else if (pcm.fallback === 'language') problem(s.botId, s.guildId, 'voice-fallback', languageName(item.lang, 'fr'))
        else if (pcm.fallback) problem(s.botId, s.guildId, 'fallback')
        else clearProblems(s.botId, s.guildId, 'fallback', 'synth-failed', 'local-missing', 'local-failed', 'local-slow')
        item.frames = await toOpusFrames(await shape(pcm, profile.speed, profile.volume))
        if (stale()) return
        item.named = named
      }
      const ready = await untilSecure(s, stale)
      if (stale()) return
      if (!ready) {
        // One new connection for this message, then the channel is given up.
        if (item.tries++ > 0) return lose(s, 'not-secure')
        problem(s.botId, s.guildId, 'not-secure', s.channelName)
        s.queue.unshift(item)
        fresh(s)
        return
      }
      if (item.about && !holds(s, item.about)) return
      // The bot changed channel meanwhile: computed again, with the name.
      if (needsName() !== named) return void s.queue.unshift(item)
      const channel = s.channelId
      let broken = false
      const guard = setInterval(() => {
        if (secure(s, false)) return
        broken = true
        s.player.stop(true)
      }, 20)
      try {
        s.player.play(createAudioResource(Readable.from(item.frames), { inputType: StreamType.Opus }))
        await entersState(s.player, AudioPlayerStatus.Idle, item.frames.length * 20 + 15_000)
      } finally {
        clearInterval(guard)
      }
      if (stale()) return
      // Cut on the way: it is not "read", it is said again from the start.
      if (!broken) {
        for (const id of item.informs ?? []) s.told.add(id)
        if (item.userId && s.channelId === channel) s.heard = item.userId
        clearProblems(s.botId, s.guildId, 'not-secure')
      }
      else if (++item.tries <= 3) s.queue.unshift(item)
      else problem(s.botId, s.guildId, 'not-secure', s.channelName)
    } catch {
      if (stale()) return
      problem(s.botId, s.guildId, 'synth-failed')
      s.player.stop(true)
    } finally {
      if (!stale()) {
        s.current = null
        void pump(s)
      }
    }
  }

  // ------------------------------------------------------------------ queue
  const enqueue = (botId: string, guildId: string, req: Request): Promise<Reply> =>
    serial(`q:${keyOf(botId, guildId)}`, async (): Promise<Reply> => {
      const profile = profileOf(botId, guildId)
      if (!profile) return 'off'
      const key = keyOf(botId, guildId)
      let s = sessions.get(key)
      // A plain message only brings the bot along where the server asked for it.
      const calls = req.source === 'command' || (profile.joinAuthor && dismissed.get(key) !== 'leave')
      if ((!s || s.channelId !== req.channelId) && !calls) return 'not-with-bot'
      // A channel with people in it keeps its bot.
      if (s && s.channelId !== req.channelId && humans(s)) return 'busy'
      if (s && s.queue.length >= TTS_MAX_QUEUE) return 'full'
      if (s && s.queue.filter((i) => i.userId === req.userId).length >= TTS_MAX_PER_MEMBER) return 'member-full'

      let info: GuildInfo
      try {
        info = await guildInfo(botId, guildId)
      } catch {
        return 'failed'
      }
      const channel = info.channels.find((c) => c.id === req.channelId)
      const why = obstacle(info, botId, guildId, req.channelId)
      if (why) {
        guildCache.delete(key)
        problem(botId, guildId, why, channel?.name)
        return why === 'stage' ? 'unsupported' : why === 'full' ? 'channel-full' : (why as Reply)
      }
      clearProblems(botId, guildId, 'no-view', 'no-connect', 'no-speak', 'full', 'afk', 'stage')

      const { voice, lang } = await voiceOf(profile, req.userId)
      const names = {
        user: (id: string) => req.mentionNames?.[id],
        channel: (id: string) => info.channels.find((c) => c.id === id)?.name,
        role: (id: string) => info.roles.find((r) => r.id === id)?.name
      }
      const text = spokenText(req.raw, names, lang)
      // Each local engine has its own rewrites; the backups are given the full table.
      const engine = engineOf(voice)
      const spoken = spokenText(pronounce(req.raw, lang, deps.store().words[botId]), names, lang)
      const own = engine === 'default' ? undefined : spokenText(pronounce(req.raw, lang, deps.store().words[botId], engine), names, lang)
      // Nothing to read, or only the online voice could and it is not allowed: silence.
      if (!spoken || (!profile.online && onlineAlone(spoken, voice))) return 'empty'

      // Things may have changed while waiting.
      if (closed || profileOf(botId, guildId) !== profile) return 'off'
      if (deps.hub.voiceStatesOf(botId, guildId).get(req.userId)?.channelId !== req.channelId) return 'not-in-voice'
      s = sessions.get(key)
      if (s && s.channelId !== req.channelId) {
        if (humans(s)) return 'busy'
        s.queue = []
        drop(s)
        s.player.stop(true)
        move(s, req.channelId, channel?.name ?? req.channelId)
      }
      dismissed.delete(key)
      s ??= join(botId, guildId, req.channelId, channel?.name ?? req.channelId)
      // What is shown stays as written; only the voice gets the pronunciation.
      s.queue.push({
        id: String(++messageSeq),
        name: req.name,
        text: text || spoken,
        source: req.source,
        say: spoken,
        sayLocal: own,
        sayName: profile.sayName,
        voice,
        lang,
        userId: req.userId,
        at: Date.now(),
        tries: 0
      })
      deps.changed()
      void pump(s)
      return 'queued'
    })

  const control = (botId: string, guildId: string, action: TtsControl): boolean => {
    const s = sessions.get(keyOf(botId, guildId))
    if (!s) return false
    if (action === 'leave') dismiss(s, 'leave')
    else if (action === 'clear') {
      rebase(s)
      s.queue = []
      deps.changed()
    } else if (action === 'stop') {
      rebase(s)
      s.queue = []
      drop(s)
      // Not forced: the player closes with its silence packets, so the cut does not click.
      s.player.stop()
      deps.changed()
    } else {
      if (!s.current) return false
      drop(s)
      s.player.stop()
      void pump(s)
    }
    return true
  }

  // --------------------------------------------------------------- commands
  /** Ours only when the id and the content both say so: in doubt it is not. */
  const isOurs = (key: string, c: Command): boolean => {
    if (deps.store().commands[key]?.[c.name] !== c.id) return false
    const def = [...commandDefs(true), ...helpDefs].find((d) => d.name === c.name)
    const sent = deps.store().prints[key]?.[c.name] ?? (def && printOf(def))
    return printOf(c) === sent
  }
  /** Stops counting a command as ours. Nothing is deleted on Discord. */
  const forget = (key: string, name: string): void => {
    delete deps.store().commands[key]?.[name]
    delete deps.store().prints[key]?.[name]
  }
  const keep = (key: string, name: string, c: Command): void => {
    ;(deps.store().commands[key] ??= {})[name] = c.id
    ;(deps.store().prints[key] ??= {})[name] = printOf(c)
    deps.save()
  }
  /** Forgets every command of ours that Discord now shows as someone else's. */
  const review = (key: string, listed: Command[]): number => {
    let lost = 0
    for (const [name, id] of Object.entries(deps.store().commands[key] ?? {})) {
      const there = listed.find((c) => c.id === id)
      if (there && !isOurs(key, there)) {
        forget(key, name)
        lost++
      }
    }
    if (lost) deps.save()
    return lost
  }

  const syncCommands = (botId: string, guildId: string): Promise<void> =>
    serial(`c:${keyOf(botId, guildId)}`, async () => {
      const profile = profileOf(botId, guildId)
      const appId = deps.hub.selfOf(botId)?.id
      if (!profile || !appId) return
      const key = keyOf(botId, guildId)
      const signature = String(profile.sources.command)
      if (synced.get(key) === signature) return
      synced.set(key, signature)
      const base = `/applications/${appId}/guilds/${guildId}/commands`
      try {
        const existing = await json<Command[]>(botId, base)
        // A global command of the same name would show up twice next to ours.
        const global = await json<Command[]>(botId, `/applications/${appId}/commands`)
        const slash = (c: Command): boolean => (c.type ?? 1) === 1
        review(key, existing)
        // A recorded command that is gone is made again.
        for (const [name, id] of Object.entries(deps.store().commands[key] ?? {})) {
          if (!existing.some((c) => c.id === id)) forget(key, name)
        }
        /** Someone else's: not recorded as ours, and not saying what we would say. */
        const foreign = (c: Command, print: string): boolean => slash(c) && !isOurs(key, c) && printOf(c) !== print
        // Another tool's help is left alone: ours then goes by its second name.
        const [first, second] = helpDefs
        const names = [first.name, first.name_localizations?.['fr']]
        const helpTaken =
          global.some((c) => slash(c) && names.includes(c.name)) ||
          existing.some((c) => names.includes(c.name) && foreign(c, printOf(first)))
        const wanted = commandDefs(profile.sources.command).map((def) => (helpTaken && def.name === first.name ? second : def))
        clearProblems(botId, guildId, 'command-conflict', 'command-denied')
        for (const def of wanted) {
          const taken =
            global.some((c) => slash(c) && c.name === def.name) ||
            existing.some((c) => c.name === def.name && foreign(c, printOf(def)))
          if (taken) {
            forget(key, def.name)
            problem(botId, guildId, 'command-conflict', def.name)
            continue
          }
          const r = await rest(botId, base, 'POST', { type: 1, ...def })
          if (!r.ok) throw new Error(`http-${r.status}`)
          // Recorded at once: a later refusal must not lose those already made.
          keep(key, def.name, (await r.json()) as Command)
        }
        // What is left and no longer wanted was checked above to be ours.
        for (const [name, id] of Object.entries(deps.store().commands[key] ?? {})) {
          if (wanted.some((d) => d.name === name)) continue
          if (existing.some((c) => c.id === id)) await rest(botId, `${base}/${id}`, 'DELETE')
          forget(key, name)
        }
        deps.save()
        deps.changed()
      } catch {
        synced.delete(key)
        problem(botId, guildId, 'command-denied')
      }
    })

  /** Removes this module's own commands from a server, one by one, after looking at each. */
  const dropCommands = (botId: string, guildId: string): Promise<void> => {
    const key = keyOf(botId, guildId)
    synced.delete(key)
    return serial(`c:${key}`, async () => {
      const appId = deps.hub.selfOf(botId)?.id ?? botAppIds.get(botId)
      if (!deps.store().commands[key] || !appId) return
      const base = `/applications/${appId}/guilds/${guildId}/commands`
      try {
        const listed = await json<Command[]>(botId, base)
        for (const c of listed) if (isOurs(key, c)) await rest(botId, `${base}/${c.id}`, 'DELETE')
        delete deps.store().commands[key]
        delete deps.store().prints[key]
        deps.save()
      } catch {
        // Unable to look: nothing is removed, the next occasion tries again.
        deps.log('warn', `commandes non retirées (bot ${botId}, serveur ${guildId})`)
      }
    })
  }

  /**
   * Another tool may have rewritten a command since the last sync, under the same
   * id: look before answering. A slow or silent Discord does not hold the answer.
   */
  const stillOurs = async (botId: string, guildId: string, c: BotCommand): Promise<boolean> => {
    const key = keyOf(botId, guildId)
    const look = json<Command[]>(botId, `/applications/${c.appId}/guilds/${guildId}/commands`).then(
      (listed) => {
        lookedAt.set(key, Date.now())
        if (review(key, listed)) {
          synced.delete(key)
          void syncCommands(botId, guildId)
        }
        return !listed.some((x) => x.id === c.commandId) || deps.store().commands[key]?.[c.name] === c.commandId
      },
      () => true
    )
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), CHECK_MS)))
    return Promise.race([look, late]).finally(() => clearTimeout(timer))
  }
  const botAppIds = new Map<string, string>()
  /** When the command list of a server was last read before answering. */
  const lookedAt = new Map<string, number>()
  /** Each keystroke of /tts-voice asks for choices: one look covers them all. */
  const typing = (key: string): boolean => Date.now() - (lookedAt.get(key) ?? 0) < TYPING_MS

  /** The server each command being answered comes from. */
  const asked = new WeakMap<BotCommand, string>()
  const owned = (key: string): Set<string> => new Set(Object.keys(deps.store().commands[key] ?? {}))
  const text = (c: BotCommand, r: Reply, detail?: string): string =>
    replyText(r, c.locale, detail, helpName(owned(asked.get(c) ?? ''), c.locale), owned(asked.get(c) ?? '').has('join'))

  /** What the help and /join may promise on this server. */
  const usage = (botId: string, profile: TtsProfile): Usage => {
    const commands = owned(keyOf(botId, profile.guildId))
    if (!profile.sources.command) commands.delete('tts')
    // Without the Message Content Intent no message is read at all.
    const reads = content.get(botId) === true
    return {
      commands,
      channelId: reads && profile.sources.channel ? profile.textChannelId || undefined : undefined,
      voiceChat: reads && profile.sources.voiceChat,
      // After a /leave a plain message no longer brings the bot.
      joinsAuthor: profile.joinAuthor && dismissed.get(keyOf(botId, profile.guildId)) !== 'leave',
      follows: profile.follow && profile.followed.length > 0,
      announces: profile.announce
    }
  }

  /** A reply Discord did not take. Never the URL: it carries the interaction token. */
  const replied = (botId: string, c: BotCommand, sent: Promise<Response>): Promise<void> =>
    sent.then(
      (r) => {
        if (!r.ok) deps.log('warn', `réponse à /${c.name} refusée (bot ${botId}, HTTP ${r.status})`)
      },
      (e: unknown) => deps.log('warn', `réponse à /${c.name} non envoyée (bot ${botId}, ${e instanceof Error ? e.name : 'erreur'})`)
    )
  const answer = (c: BotCommand, type: number, data?: unknown): Promise<unknown> =>
    replied((asked.get(c) ?? '').split(':')[0], c, rest('', `/interactions/${c.id}/${c.token}/callback`, 'POST', { type, data }, false))
  const say = (c: BotCommand, r: Reply, detail?: string): Promise<unknown> =>
    answer(c, 4, { content: text(c, r, detail), flags: 64, allowed_mentions: { parse: [] } })

  /** /join: comes to the member, but does not abandon people without their say. */
  const summon = (botId: string, guildId: string, c: BotCommand): Promise<void> =>
    serial(`q:${keyOf(botId, guildId)}`, async () => {
      const key = keyOf(botId, guildId)
      const where = deps.hub.voiceStatesOf(botId, guildId).get(c.userId)?.channelId
      if (!where) return void (await say(c, 'not-in-voice'))
      let s = sessions.get(key)
      if (s?.channelId === where) return void (await say(c, 'already'))
      if (s && humans(s) && !c.canMove) return void (await say(c, 'elsewhere', `<#${s.channelId}>`))
      await answer(c, 5, { flags: 64 })
      const reply = async (r: Reply, detail?: string): Promise<void> => {
        await replied(botId, c, rest(botId, `/webhooks/${c.appId}/${c.token}/messages/@original`, 'PATCH', { content: text(c, r, detail), allowed_mentions: { parse: [] } }, false))
      }
      let info: GuildInfo
      try {
        info = await guildInfo(botId, guildId, 5000)
      } catch {
        return reply('failed')
      }
      const name = info.channels.find((x) => x.id === where)?.name ?? where
      const why = obstacle(info, botId, guildId, where)
      if (why) {
        problem(botId, guildId, why, name)
        return reply(why === 'stage' ? 'unsupported' : why === 'full' ? 'channel-full' : (why as Reply))
      }
      const profile = profileOf(botId, guildId)
      if (closed || !profile) return reply('off')
      dismissed.delete(key)
      blocked.delete(`${key}:${where}`)
      s = sessions.get(key)
      if (!s) stayOrLeave(join(botId, guildId, where, name))
      else {
        s.queue = []
        drop(s)
        s.player.stop(true)
        move(s, where, name)
      }
      deps.changed()
      await reply('joined', nextStep(usage(botId, profile), c.locale))
    })

  const autocomplete = async (c: BotCommand, profile: TtsProfile | undefined): Promise<void> => {
    const q = plain(c.options[c.focused ?? ''] ?? '')
    const fr = c.locale.startsWith('fr')
    const all = await voices(profile?.online ?? false)
    const found: { name: string; value: string; keys: string }[] = []
    if (c.focused === 'language') {
      for (const code of new Set(all.map((v) => languageOf(v.lang)))) {
        const name = languageName(code, c.locale)
        found.push({ name, value: code, keys: `${name} ${languageName(code, 'en')} ${code}` })
      }
      found.sort((a, b) => a.name.localeCompare(b.name, fr ? 'fr' : 'en'))
    } else {
      const lang = c.options['language']
      for (const v of [...all].sort((a, b) => Number(b.kind === 'neural') - Number(a.kind === 'neural'))) {
        if (lang && lang !== 'auto' && languageOf(v.lang) !== lang) continue
        const kind = v.kind === 'online' ? (fr ? 'en ligne' : 'online') : fr ? 'locale' : 'local'
        const label = v.kind === 'online' ? languageName(v.lang, c.locale) : v.label
        found.push({ name: `${label} (${kind})`.slice(0, 100), value: v.id, keys: `${label} ${v.lang} ${v.label}` })
      }
    }
    found.unshift({ name: fr ? 'Voix par défaut du serveur' : 'Server default voice', value: 'auto', keys: 'auto defaut default' })
    const choices = found.filter((f) => plain(f.keys).includes(q)).slice(0, 25)
    await answer(c, 8, { choices: choices.map(({ name, value }) => ({ name, value })) })
  }

  const chooseVoice = async (c: BotCommand, guildId: string, profile: TtsProfile): Promise<void> => {
    const { language = '', voice = '' } = c.options
    const st = deps.store()
    const who = `${guildId}:${c.userId}`
    if (language === 'auto' || voice === 'auto') {
      delete st.memberVoices[who]
      deps.save()
      return void (await say(c, 'voice-reset'))
    }
    const all = await voices(profile.online)
    if (isLockedVoice(voice)) return void (await say(c, 'voice-locked'))
    if (voice) {
      const v = all.find((x) => x.id === voice)
      if (!v || (language && languageOf(v.lang) !== language)) return void (await say(c, 'voice-unknown'))
      st.memberVoices[who] = { lang: languageOf(v.lang), voice: v.id }
      deps.save()
      return void (await say(c, 'voice-set', v.kind === 'online' ? languageName(v.lang, c.locale) : v.label))
    }
    if (!language) return void (await say(c, 'voice-none'))
    if (!all.some((x) => languageOf(x.lang) === language)) return void (await say(c, 'voice-unknown'))
    // A language with a single voice needs no second question. Without the online
    // voice, the local one of that language is kept by name.
    const mine = all.filter((x) => languageOf(x.lang) === language)
    const only = mine.length === 1
    // The voice of the server comes before the first one listed, which is a system voice.
    const local = only || !profile.online ? (mine.find((x) => x.id === profile.voice) ?? mine[0]).id : undefined
    st.memberVoices[who] = { lang: language, ...(local ? { voice: local } : {}) }
    deps.save()
    await say(c, only ? 'voice-only' : 'language-set', languageName(language, c.locale))
  }

  const onCommand = async (botId: string, c: BotCommand): Promise<void> => {
    const guildId = c.guildId
    if (!guildId) return
    // Only commands this module created: another tool's command is not ours to answer.
    const mine = deps.store().commands[keyOf(botId, guildId)]
    if (!mine || mine[c.name] !== c.commandId) return
    if (!(c.autocomplete && typing(keyOf(botId, guildId))) && !(await stillOurs(botId, guildId, c))) return
    asked.set(c, keyOf(botId, guildId))
    const profile = profileOf(botId, guildId)
    if (c.autocomplete) return autocomplete(c, profile)
    if (!profile) return void (await say(c, 'off'))
    if (helpDefs.some((d) => d.name === c.name)) {
      return void (await answer(c, 4, { content: helpText(usage(botId, profile), c.locale), flags: 64, allowed_mentions: { parse: [] } }))
    }
    if (c.name === 'join') return summon(botId, guildId, c)
    const where = deps.hub.voiceStatesOf(botId, guildId).get(c.userId)?.channelId
    const s = sessions.get(keyOf(botId, guildId))
    if (c.name === 'tts') {
      if (!profile.sources.command) return void (await say(c, 'off'))
      if (!where) return void (await say(c, 'not-in-voice'))
      // Checking rights and names may take longer than Discord's three seconds.
      await answer(c, 5, { flags: 64 })
      const r = await enqueue(botId, guildId, {
        userId: c.userId, name: c.displayName, raw: c.options['text'] ?? '', channelId: where, source: 'command'
      })
      await replied(botId, c, rest(botId, `/webhooks/${c.appId}/${c.token}/messages/@original`, 'PATCH', { content: text(c, r) }, false))
      return
    }
    if (c.name === 'tts-voice') return chooseVoice(c, guildId, profile)
    if (!s) return void (await say(c, c.name === 'leave' ? 'not-connected' : 'nothing'))
    if (where !== s.channelId && !c.canMove) return void (await say(c, 'not-with-bot'))
    if (c.name === 'leave') {
      control(botId, guildId, 'leave')
      await say(c, 'left')
    } else if (c.name === 'tts-skip') await say(c, control(botId, guildId, 'skip') ? 'skipped' : 'nothing')
    else if (c.name === 'tts-stop') {
      control(botId, guildId, 'stop')
      await say(c, 'stopped')
    }
  }

  // ----------------------------------------------------------------- gateway
  const onMessage = (botId: string, m: BotMessage): void => {
    if (m.authorBot) knownBots.add(m.authorId)
    const guildId = m.guildId
    if (!guildId || m.authorBot || m.authorId === deps.hub.selfOf(botId)?.id) return
    if ((m.type !== 0 && m.type !== 19) || !m.content.trim()) return
    const profile = profileOf(botId, guildId)
    if (!profile) return
    const where = deps.hub.voiceStatesOf(botId, guildId).get(m.authorId)?.channelId
    if (!where) return
    // One decision per message, so both sources can never read it twice.
    const source =
      profile.sources.channel && m.channelId === profile.textChannelId
        ? 'channel'
        : profile.sources.voiceChat && m.channelId === where
          ? 'voiceChat'
          : null
    if (!source) return
    void enqueue(botId, guildId, {
      userId: m.authorId, name: m.displayName ?? m.authorName, raw: m.content, channelId: where, source, mentionNames: m.mentionNames
    })
  }

  const onVoiceState = (botId: string, v: BotVoiceState): void => {
    if (v.bot) knownBots.add(v.userId)
    if (!v.guildId) return
    if (v.name) nicknames.set(`${v.guildId}:${v.userId}`, v.name)
    const key = keyOf(botId, v.guildId)
    const s = sessions.get(key)
    const self = v.userId === deps.hub.selfOf(botId)?.id
    const stale = !!v.sessionId && !!s?.stale.has(v.sessionId)
    if (self && !v.channelId && !stale) {
      const o = ownOf(key)
      // The echo of one of our own departures, however late.
      if (o.leaves > 0) return void o.leaves--
      // With no session here, it is the echo of the doubtful departure itself.
      if (!s && o.doubt > 0) o.doubt--
      o.present = false
    }
    const profile = profileOf(botId, v.guildId)
    if (!profile) return
    if (self && s) {
      if (!v.channelId) {
        // The end of a session from before an outage, not a kick.
        if (stale) {
          // It took the voice with it, unless the state was handed over in time.
          const held = s.stale.has(s.voiceSession) && s.conn.state.status === VoiceConnectionStatus.Ready
          if (held && !s.away) {
            ownOf(key).present = false
            s.heard = undefined
            fresh(s)
          }
          return
        }
        // Discord had not yet answered our last join: this is about an earlier state.
        if (!s.answered) return
        if (!ownOf(key).doubt) return dismiss(s) // disconnected by a moderator
        // Maybe the echo of a departure from an unanswered join: then the answer
        // to the join sent after it is right behind.
        s.ousted ??= setTimeout(() => dismiss(s), ECHO_MS)
        return
      }
      s.answered = true
      const o = ownOf(key)
      if (s.ousted) {
        clearTimeout(s.ousted)
        s.ousted = null
        o.doubt--
      }
      if (!o.leaves) {
        o.present = true
        o.asked = false
      }
      if (v.sessionId) {
        s.voiceSession = v.sessionId
        s.stale.delete(v.sessionId)
      }
      if (v.channelId !== s.channelId) {
        s.channelId = v.channelId
        s.channelName = guildCache.get(s.key)?.channels.find((c) => c.id === v.channelId)?.name ?? v.channelId
        s.heard = undefined
        rebase(s)
        deps.changed()
      }
    }
    // A followed member arriving somewhere calls the bot back, even after a dismissal.
    if (profile.follow && v.channelId && profile.followed.some((m) => m.id === v.userId)) {
      if (arrivals.get(key)?.get(v.userId)?.channelId !== v.channelId) dismissed.delete(key)
    }
    calls(botId, v.guildId)
    if (s) {
      stayOrLeave(s)
      note(s)
    } else if (!self) void follow(botId, v.guildId)
  }

  /**
   * What is already there when the bot arrives: a followed member to join, or else
   * a voice channel left over from an earlier connection, to leave.
   */
  const settle = async (botId: string, guildId: string): Promise<void> => {
    const selfId = deps.hub.selfOf(botId)?.id
    // Before GUILD_CREATE nobody seems to be anywhere: decide nothing yet.
    if (!selfId || !profileOf(botId, guildId) || !deps.hub.voiceKnown(botId, guildId)) return
    if (await follow(botId, guildId)) return
    const s = sessions.get(keyOf(botId, guildId))
    if (s) stayOrLeave(s)
    else if (deps.hub.voiceStatesOf(botId, guildId).has(selfId)) {
      ownOf(keyOf(botId, guildId)).present = true
      sendVoice(botId, keyOf(botId, guildId), { op: 4, d: { guild_id: guildId, channel_id: null, self_mute: false, self_deaf: false } })
    }
  }

  const syncBot = (botId: string): void => {
    const self = deps.hub.selfOf(botId)
    if (!self) return
    botAppIds.set(botId, self.id)
    const present = new Set(deps.hub.guildsOf(botId).map((g) => g.id))
    for (const p of deps.store().profiles) {
      if (p.botId !== botId || !present.has(p.guildId)) continue
      void syncCommands(botId, p.guildId)
      void settle(botId, p.guildId)
    }
  }

  const release = (botId: string): void => {
    for (const s of Array.from(sessions.values())) if (s.botId === botId) destroy(s)
    if (acquired.delete(botId)) deps.hub.release(botId, CONSUMER)
    // Without its handlers, no echo will be heard any more.
    for (const key of Array.from(own.keys())) if (key.startsWith(`${botId}:`)) own.delete(key)
  }

  // ------------------------------------------------------------------ intents
  const activeProfiles = (): TtsProfile[] => {
    const st = deps.store()
    return st.running ? st.profiles.filter((p) => p.enabled && botRuns(st.botSwitches, p.botId)) : []
  }
  const readsMessages = (botId: string): boolean =>
    activeProfiles().some((p) => p.botId === botId && (p.sources.channel || p.sources.voiceChat))

  /**
   * Asks Discord which privileged intents the bot really has, so that a refusal
   * is blamed on the right one and the other tools of the bot are left alone.
   */
  const checkIntents = async (botId: string, refusedByGateway = false): Promise<void> => {
    if (checking.has(botId)) return
    checking.add(botId)
    // Nothing known yet: another tool of this bot waits a moment to connect with us.
    const letGo = content.has(botId) ? null : deps.hub.hold(botId)
    let flags: number | null = null
    try {
      flags = (await json<{ flags?: number }>(botId, '/applications/@me')).flags ?? 0
    } catch {
      /* unknown: ask for the intent, the gateway will tell */
    }
    checking.delete(botId)
    if (closed || !activeProfiles().some((p) => p.botId === botId)) return letGo?.()
    if (flags === null) {
      unanswered.set(botId, (unanswered.get(botId) ?? 0) + 1)
      // Keep what is known; a refusal of what we asked is knowledge too. Knowing
      // nothing, only ask the gateway if no working connection is at stake.
      if (refusedByGateway && content.get(botId)) content.set(botId, false)
      // A tool already waiting on this bot is such a stake: do not risk a refusal.
      else if (!content.has(botId)) content.set(botId, deps.hub.statusOf(botId).link !== 'live' && !deps.hub.intentsOf(botId))
    } else {
      unanswered.delete(botId)
      content.set(botId, !!(flags & HAS_CONTENT))
    }
    if (refusedByGateway && flags !== null) {
      const asked = deps.hub.intentsOf(botId)
      const missing = [
        asked & GUILD_MEMBERS && !(flags & HAS_MEMBERS) ? 'Server Members' : '',
        asked & GUILD_PRESENCES && !(flags & HAS_PRESENCE) ? 'Presence' : ''
      ].filter(Boolean)
      if (missing.length) problem(botId, '', 'other-intent', missing.join(', '))
    }
    apply()
    letGo?.()
  }

  /** While the intent is missing, looks again now and then: no gateway involved. */
  const recheckLater = (botId: string): void => {
    if (rechecks.has(botId)) return
    rechecks.set(
      botId,
      setTimeout(() => {
        rechecks.delete(botId)
        if (!closed && readsMessages(botId) && content.get(botId) === false) void checkIntents(botId)
      }, Math.min(recheckMs * 2 ** (unanswered.get(botId) ?? 0), MAX_RECHECK_MS))
    )
  }

  const onGuilds = (botId: string): void => {
    const present = new Set(deps.hub.guildsOf(botId).map((g) => g.id))
    for (const s of Array.from(sessions.values())) if (s.botId === botId && !present.has(s.guildId)) destroy(s)
    // Gone from a server: its commands went too, and are made again on return.
    for (const p of deps.store().profiles) {
      if (p.botId !== botId || present.has(p.guildId)) continue
      synced.delete(keyOf(botId, p.guildId))
      guildCache.delete(keyOf(botId, p.guildId))
      own.delete(keyOf(botId, p.guildId)) // nor is a departure from it echoed
    }
    for (const s of Array.from(sessions.values())) {
      if (s.botId === botId && s.away && deps.hub.voiceKnown(botId, s.guildId)) resume(s)
    }
    syncBot(botId)
    deps.changed()
  }

  const handlers = (botId: string): BotHandlers => ({
    onGuilds: () => onGuilds(botId),
    onReady: () => deps.changed(),
    onMessage: (m) => onMessage(botId, m),
    onCommand: (c) => void onCommand(botId, c).catch(() => deps.log('warn', `commande en échec (bot ${botId})`)),
    onVoiceState: (v) => onVoiceState(botId, v),
    onVoiceGateway: (type, data) => {
      const adapter = adapters.get(keyOf(botId, String(data['guild_id'] ?? '')))
      if (!adapter) return
      if (type === 'VOICE_SERVER_UPDATE') adapter.onVoiceServerUpdate(data as never)
      else if (data['user_id'] === deps.hub.selfOf(botId)?.id && data['channel_id']) adapter.onVoiceStateUpdate(data as never)
    },
    onStatus: (link, detail) => {
      if (link === 'live') clearProblems(botId, '', 'other-intent', 'too-many-connections')
      else {
        goAway(botId)
        if (detail === 'trop-de-connexions') problem(botId, '', 'too-many-connections')
        // A new session may have missed a kick: check the commands again.
        for (const key of Array.from(synced.keys())) if (key.startsWith(`${botId}:`)) synced.delete(key)
      }
      // Out of this fan-out first: the answer changes what the hub connects with.
      if (detail === 'intents-privilegies-desactives' && link === 'error') setImmediate(() => void checkIntents(botId, true))
      deps.changed()
    }
  })

  /** Brings the connections, sessions and commands in line with the settings. */
  const apply = (retryBlocked = false): void => {
    if (closed) return
    if (retryBlocked) blocked.clear()
    const st = deps.store()
    if (!st.running) {
      dismissed.clear()
      content.clear()
      unanswered.clear()
    }
    const active = activeProfiles()
    const activeKeys = new Set(active.map((p) => keyOf(p.botId, p.guildId)))
    for (const s of Array.from(sessions.values())) if (!activeKeys.has(s.key)) destroy(s)
    for (const key of Object.keys(st.commands)) {
      const [botId, guildId] = key.split(':')
      if (!activeKeys.has(key)) void dropCommands(botId, guildId)
    }
    const bots = new Set(active.map((p) => p.botId))
    for (const botId of Array.from(acquired)) if (!bots.has(botId) || !deps.token(botId)) release(botId)
    for (const key of Array.from(problems.keys())) {
      const [botId, , code] = key.split(':')
      if ((code === 'intents' || code === 'other-intent') && !bots.has(botId)) problems.delete(key)
    }
    for (const botId of bots) {
      const token = deps.token(botId)
      if (!token) continue
      const reads = readsMessages(botId)
      if (reads && !content.has(botId)) {
        void checkIntents(botId)
        continue
      }
      const listen = reads && content.get(botId) === true
      if (reads && !listen) {
        if (!problems.has(`${botId}::intents`)) problem(botId, '', 'intents')
        recheckLater(botId)
      } else clearProblems(botId, '', 'intents')
      acquired.add(botId)
      deps.hub.acquire(botId, CONSUMER, token, GUILDS | GUILD_VOICE_STATES | (listen ? GUILD_MESSAGES | MESSAGE_CONTENT : 0), handlers(botId))
      syncBot(botId)
    }
    deps.changed()
  }

  return {
    apply,
    control,
    enqueue,
    voices,
    sessions: (): TtsSession[] =>
      Array.from(sessions.values(), (s) => {
        const pub = ({ id, name, text, source }: Item): TtsQueueItem => ({ id, name, text: text.slice(0, 120), source })
        return {
          botId: s.botId,
          guildId: s.guildId,
          channelId: s.channelId,
          channelName: s.channelName,
          connected: s.conn.state.status === VoiceConnectionStatus.Ready,
          speaking: s.current ? pub(s.current) : null,
          queue: s.queue.map(pub)
        }
      }),
    problems: (): TtsProblem[] => Array.from(problems.values()),
    /** On quit: leave every voice channel now; commands stay for next time. */
    close: (): void => {
      closed = true
      for (const t of [...offline.values(), ...rechecks.values()]) clearTimeout(t)
      for (const botId of Array.from(acquired)) release(botId)
      for (const s of Array.from(sessions.values())) destroy(s)
    },
    idle: (): Promise<unknown> => Promise.all(chains.values())
  }
}
