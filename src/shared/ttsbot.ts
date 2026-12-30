// Contract for the TTS Bot module: a real Discord *bot* joins a voice channel and
// reads messages aloud. Message text only ever lives in memory.
import { isLockedVoice } from './ttsCatalogue'

/** Fixed technical bounds, deliberately not user settings. */
export const TTS_MAX_QUEUE = 30
export const TTS_MAX_CHARS = 500
/** Messages one member may have waiting, so that nobody takes the whole queue. */
export const TTS_MAX_PER_MEMBER = 5
export const TTS_MAX_FOLLOWED = 50

/** A member the bot joins as soon as they enter a voice channel. */
export interface TtsMember {
  id: string
  name: string
  avatar: string | null
}

export interface TtsSources {
  channel: boolean
  voiceChat: boolean
  command: boolean
}

/** The settings of one bot on one server. */
export interface TtsProfile {
  botId: string
  guildId: string
  guildName: string
  enabled: boolean
  textChannelId: string
  sources: TtsSources
  voice: string
  /** A locked voice was found in the settings and replaced: said until another voice is chosen. */
  voiceLocked?: true
  speed: number
  volume: number
  sayName: boolean
  /** Whether the free online voice may be used, which sends the text to Google. */
  online: boolean
  /** Join the author of a message that is to be read. */
  joinAuthor: boolean
  /** Join the followed members as soon as they are in voice. */
  follow: boolean
  followed: TtsMember[]
  /** Say who joins or leaves the voice channel. */
  announce: boolean
}

/** A word of a bot's own list, and how to say it. */
export interface TtsWord {
  word: string
  say: string
}

export const TTS_MAX_WORDS = 100
export const TTS_MAX_WORD_CHARS = 32
export const TTS_MAX_SAY_CHARS = 80
/** One whole word, as the reading matches them. */
export const TTS_WORD = /^[\p{L}\p{M}\p{N}]+(?:[_-]+[\p{L}\p{M}\p{N}]+)*$/u

/** A pronunciation needs something a voice can say. */
export const TTS_SAYABLE = /[\p{L}\p{N}]/u

/** Capitals and accents do not tell two words apart. */
export const wordKey = (word: string): string => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** A bot's list as it may be kept: whole words, bounded, the last entry of a word wins. */
export function cleanWords(raw: unknown): TtsWord[] {
  if (!Array.isArray(raw)) return []
  const out = new Map<string, TtsWord>()
  for (const w of raw as Partial<TtsWord>[]) {
    const word = typeof w?.word === 'string' ? w.word.trim() : ''
    const say = typeof w?.say === 'string' ? w.say.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim() : ''
    if (word.length > TTS_MAX_WORD_CHARS || !TTS_WORD.test(word) || !TTS_SAYABLE.test(say)) continue
    out.set(wordKey(word), { word, say: say.slice(0, TTS_MAX_SAY_CHARS) })
  }
  return Array.from(out.values()).slice(0, TTS_MAX_WORDS)
}

export interface TtsVoice {
  id: string
  label: string
  lang: string
  kind: 'online' | 'system' | 'neural'
}

export interface TtsBotInfo {
  id: string
  label: string
  botName: string | null
  botAvatar: string | null
  link: 'live' | 'connecting' | 'offline'
  detail: string | null
}

export interface TtsQueueItem {
  id: string
  name: string
  text: string
  source: keyof TtsSources
}

export interface TtsSession {
  botId: string
  guildId: string
  channelId: string
  channelName: string
  connected: boolean
  speaking: TtsQueueItem | null
  queue: TtsQueueItem[]
}

export interface TtsProblem {
  botId: string
  guildId: string
  code: TtsProblemCode
  /** A voice channel name, when the line is about one. */
  detail?: string
  at: number
}

export type TtsProblemCode =
  | 'intents'
  | 'command-conflict'
  | 'command-denied'
  | 'no-view'
  | 'no-connect'
  | 'no-speak'
  | 'join-failed'
  | 'full'
  | 'afk'
  | 'stage'
  | 'voice-lost'
  | 'synth-failed'
  | 'fallback'
  | 'voice-fallback'
  | 'voice-locked'
  | 'local-missing'
  | 'local-failed'
  | 'local-slow'
  | 'other-intent'
  | 'gateway-lost'
  | 'too-many-connections'
  | 'not-secure'

export interface TtsState {
  /** botId → its pronunciation list. */
  words: Record<string, TtsWord[]>
  running: boolean
  bots: TtsBotInfo[]
  profiles: TtsProfile[]
  sessions: TtsSession[]
  problems: TtsProblem[]
}

export interface TtsGuild {
  guildId: string
  guildName: string
  channels: { id: string; name: string }[]
}

/** skip: next message; clear: empty the queue; stop: both, and stay; leave: quit the channel. */
export type TtsControl = 'skip' | 'clear' | 'stop' | 'leave'

export const TTS = {
  getState: 'tts:getState',
  addBot: 'tts:addBot',
  listGuilds: 'tts:listGuilds',
  listVoices: 'tts:listVoices',
  saveProfile: 'tts:saveProfile',
  removeProfile: 'tts:removeProfile',
  setRunning: 'tts:setRunning',
  searchMembers: 'tts:searchMembers',
  preview: 'tts:preview',
  saveWords: 'tts:saveWords',
  control: 'tts:control',
  event: 'tts:event'
} as const

export interface TtsApi {
  getState(): Promise<TtsState>
  addBot(label: string, token: string): Promise<{ ok: boolean; error?: string; botId?: string }>
  listGuilds(botId: string): Promise<TtsGuild[]>
  listVoices(): Promise<TtsVoice[]>
  saveProfile(p: TtsProfile): Promise<TtsState>
  removeProfile(botId: string, guildId: string): Promise<TtsState>
  setRunning(on: boolean): Promise<TtsState>
  /** By name, or by id when the query is one. */
  searchMembers(botId: string, guildId: string, query: string): Promise<TtsMember[]>
  /** WAV bytes to play locally, or an error code. */
  preview(p: { voice: string; speed: number; volume: number; text: string; online: boolean }): Promise<{ ok: boolean; wav?: Uint8Array; fallback?: boolean; reason?: string }>
  control(botId: string, guildId: string, action: TtsControl): Promise<TtsState>
  /** Replaces the pronunciation list of one bot. */
  saveWords(botId: string, words: TtsWord[]): Promise<TtsState>
  onEvent(cb: (s: TtsState) => void): () => void
}

const num = (v: unknown, min: number, max: number, def: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
const str = (v: unknown, max = 100): string => (typeof v === 'string' ? v.slice(0, max) : '')

function cleanMembers(raw: unknown): TtsMember[] {
  if (!Array.isArray(raw)) return []
  const out = new Map<string, TtsMember>()
  for (const m of raw as Partial<TtsMember>[]) {
    const id = str(m?.id, 25)
    if (/^\d{15,25}$/.test(id)) out.set(id, { id, name: str(m.name, 100), avatar: str(m.avatar, 300) || null })
  }
  return Array.from(out.values()).slice(0, TTS_MAX_FOLLOWED)
}

export function cleanProfile(raw: Partial<TtsProfile>, defVoice = 'g:fr-FR'): TtsProfile {
  const s: Partial<TtsSources> = raw.sources ?? {}
  return {
    botId: str(raw.botId),
    guildId: str(raw.guildId),
    guildName: str(raw.guildName, 200),
    enabled: raw.enabled !== false,
    textChannelId: str(raw.textChannelId),
    sources: { channel: s.channel !== false, voiceChat: s.voiceChat !== false, command: s.command !== false },
    // A locked voice written by hand or restored from a file is not kept.
    voice: (!isLockedVoice(raw.voice) && str(raw.voice, 200)) || defVoice,
    ...(isLockedVoice(raw.voice) || raw.voiceLocked === true ? { voiceLocked: true as const } : {}),
    speed: num(raw.speed, 0.75, 1.75, 1),
    volume: num(raw.volume, 0, 1.5, 1),
    sayName: raw.sayName !== false,
    online: raw.online !== false,
    joinAuthor: raw.joinAuthor === true,
    follow: raw.follow === true,
    followed: cleanMembers(raw.followed),
    announce: raw.announce === true
  }
}
