import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  SVM,
  SVM_DEFAULT_CONFIG,
  SVM_DEFAULT_PUNISHMENTS,
  SVM_RAID_FNS,
  type SvmBot,
  type SvmGuardLevel,
  type SvmGuild,
  type SvmGuildConfig,
  type SvmLog,
  type SvmLogLevel,
  type SvmOption,
  type SvmPunishment,
  type SvmRaidAction,
  type SvmRaidFn,
  type SvmResult,
  type SvmSanction,
  type SvmSanctionKind,
  type SvmState
} from '@shared/servermod'
import type { BhLink } from '@shared/bots'
import {
  botHub,
  type BotAuditEntry,
  type BotGuildInfo,
  type BotInteraction,
  type BotLink,
  type BotMemberAdd,
  type BotMemberRemove,
  type BotMemberUpdate,
  type BotMessage,
  type BotMessageDelete,
  type BotMessageUpdate,
  type BotVoiceState
} from '../../bots/hub'
import { botRegistry } from '../../bots/registry'
import { botModule } from '@shared/botmodules'
import { addBotValidated, listBots, onBotAdded, onBotRemoved, revealBot, removeBot as vaultRemoveBot } from '../../bots/vault'
import { moduleLog } from '../../logging'
import { notifyLog } from '../notifications'
import { documentFile, parseObject } from '../../vaultFile'
import {
  LINK_SVM_BADWORD_MAX,
  LINK_SVM_BADWORDS_MAX,
  LINK_SVM_CHANNEL_LISTS,
  LINK_SVM_CHANNELS,
  LINK_SVM_NUMBER_RANGE,
  LINK_SVM_NUMBERS,
  LINK_SVM_PREFIX_MAX,
  LINK_SVM_ROLE_LISTS,
  LINK_SVM_ROLES,
  LINK_SVM_TEXT_MAX,
  LINK_SVM_TEXTS,
  LINK_SVM_TOGGLES,
  LINK_SVM_VOICE,
  type LinkSvmBot,
  type LinkSvmChannel,
  type LinkSvmChannelList,
  type LinkSvmDetail,
  type LinkSvmNumber,
  type LinkSvmOption,
  type LinkSvmRole,
  type LinkSvmRoleList,
  type LinkSvmText,
  type LinkSvmToggle,
  type LinkSvmVoice
} from '@shared/link'

const DISCORD_API = 'https://discord.com/api/v10'

// ---- Phone Link bridge -----------------------------------------------------
// Lets the Phone Link host read the managed servers and flip the main per-server
// switches, with no IPC round-trip. setupServerMod wires it; null until then.
/** The editable fields of a focused server (everything in LinkSvmDetail bar the
 *  lists and ids), rebuilt from config without re-fetching the pick lists. */
export type ServermodLinkFields = Pick<
  LinkSvmDetail,
  'channelSel' | 'voiceSel' | 'channelLists' | 'roleSel' | 'roleLists' | 'texts' | 'badwords'
>
export interface ServermodLinkBridge {
  list(): LinkSvmBot[]
  setToggle(botId: string, guildId: string, key: string, on: boolean): boolean
  setNumber(botId: string, guildId: string, key: string, value: number): boolean
  setMode(botId: string, guildId: string, value: string): boolean
  setPrefix(botId: string, guildId: string, value: string): boolean
  /** Fetch the full editable detail of one server (async: lists channels + roles). */
  detail(botId: string, guildId: string): Promise<LinkSvmDetail | null>
  /** Rebuild just the editable fields from config (sync, no network). */
  fields(botId: string, guildId: string): ServermodLinkFields | null
  setChannel(botId: string, guildId: string, key: string, value: string | null): boolean
  setChannelList(botId: string, guildId: string, key: string, channelId: string, on: boolean): boolean
  setRole(botId: string, guildId: string, key: string, value: string | null): boolean
  setRoleList(botId: string, guildId: string, key: string, roleId: string, on: boolean): boolean
  setBadwords(botId: string, guildId: string, words: string[]): boolean
  setText(botId: string, guildId: string, key: string, value: string): boolean
  /** Run any bot command in a channel, as the owner (dashboard/phone console). */
  runCommand(botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult>
}
let servermodBridge: ServermodLinkBridge | null = null
export const servermodLink = {
  list: (): LinkSvmBot[] => servermodBridge?.list() ?? [],
  setToggle: (botId: string, guildId: string, key: string, on: boolean): boolean =>
    servermodBridge?.setToggle(botId, guildId, key, on) ?? false,
  setNumber: (botId: string, guildId: string, key: string, value: number): boolean =>
    servermodBridge?.setNumber(botId, guildId, key, value) ?? false,
  setMode: (botId: string, guildId: string, value: string): boolean =>
    servermodBridge?.setMode(botId, guildId, value) ?? false,
  setPrefix: (botId: string, guildId: string, value: string): boolean =>
    servermodBridge?.setPrefix(botId, guildId, value) ?? false,
  detail: (botId: string, guildId: string): Promise<LinkSvmDetail | null> =>
    servermodBridge?.detail(botId, guildId) ?? Promise.resolve(null),
  fields: (botId: string, guildId: string): ServermodLinkFields | null =>
    servermodBridge?.fields(botId, guildId) ?? null,
  setChannel: (botId: string, guildId: string, key: string, value: string | null): boolean =>
    servermodBridge?.setChannel(botId, guildId, key, value) ?? false,
  setChannelList: (botId: string, guildId: string, key: string, channelId: string, on: boolean): boolean =>
    servermodBridge?.setChannelList(botId, guildId, key, channelId, on) ?? false,
  setRole: (botId: string, guildId: string, key: string, value: string | null): boolean =>
    servermodBridge?.setRole(botId, guildId, key, value) ?? false,
  setRoleList: (botId: string, guildId: string, key: string, roleId: string, on: boolean): boolean =>
    servermodBridge?.setRoleList(botId, guildId, key, roleId, on) ?? false,
  setBadwords: (botId: string, guildId: string, words: string[]): boolean =>
    servermodBridge?.setBadwords(botId, guildId, words) ?? false,
  setText: (botId: string, guildId: string, key: string, value: string): boolean =>
    servermodBridge?.setText(botId, guildId, key, value) ?? false,
  runCommand: (botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult> =>
    servermodBridge?.runCommand(botId, guildId, channelId, text) ?? Promise.resolve({ ok: false, error: 'Gestion indisponible.' })
}

// GUILDS | GUILD_MEMBERS | GUILD_MODERATION | GUILD_VOICE_STATES | GUILD_MESSAGES
// | MESSAGE_CONTENT. GUILD_MODERATION (1<<2) carries GUILD_AUDIT_LOG_ENTRY_CREATE
// (antiraid + modlog); GUILD_VOICE_STATES (1<<7) powers voicelog. DIRECT_MESSAGES
// (1<<12) lets the bot receive DMs for modmail. MESSAGE_CONTENT and GUILD_MEMBERS
// are privileged and must be enabled in the Discord dev portal.
const INTENTS = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 7) | (1 << 9) | (1 << 12) | (1 << 15)

const PERM_ADMIN = 1n << 3n
const SEND_MESSAGES = 1n << 11n
const VIEW_CHANNEL = 1n << 10n
const READ_HISTORY = 1n << 16n
const MAX_TIMEOUT_MS = 28 * 24 * 3600 * 1000

interface BotControl {
  mainPrefix: string
  status: 'online' | 'idle' | 'dnd' | 'invisible'
  activityType: 'PLAYING' | 'STREAMING' | 'LISTENING' | 'WATCHING' | 'COMPETING'
  /** Phrases separated by ",," that rotate in the bot's presence. */
  activityText: string
  activityUrl: string
}
interface BlacklistEntry {
  id: string
  reason: string | null
}
/** Where a send that has not succeeded yet stands; absent once it has. */
interface SvmDelivery {
  tries?: number
  /** refusals by Discord (403): given up after a few */
  refused?: number
  retryAt?: number
}
interface SvmReminder extends SvmDelivery {
  id: string
  guildId: string
  channelId: string
  text: string
  at: number
  repeatMs: number | null
}
interface SvmGiveaway extends SvmDelivery {
  id: string // the giveaway message id
  guildId: string
  channelId: string
  prize: string
  winners: number
  at: number // end time
  ended: boolean
  wonBy?: string[] // last drawn winner ids, for reroll
  // a draw still to be announced (never set on draws made before this existed)
  announce?: SvmDelivery & { posted?: boolean }
  /** number of rerolls, to tell their announcements apart */
  round?: number
}
/** The participants of a giveaway could not all be read. */
class EntrantsError extends Error {
  constructor(
    message: string,
    /** the message or its channel no longer exists */
    readonly status = 0,
    readonly waitMs = 0
  ) {
    super(message)
  }
}
interface PersistBot {
  guilds: Record<string, SvmGuildConfig>
  // guildId -> userId -> sanctions
  sanctions: Record<string, Record<string, SvmSanction[]>>
  /** Per-bot Gestion switch; absent means enabled (back-compat). */
  enabled?: boolean
  control?: BotControl
  blacklist?: BlacklistEntry[]
  // guildId -> keyword -> response
  custom?: Record<string, Record<string, string>>
  reminders?: SvmReminder[]
  giveaways?: SvmGiveaway[]
  // messageId -> roleIds (button role menus)
  rolemenus?: Record<string, string[]>
  // guildId -> command -> allowed role/member ids (on top of mod roles)
  cmdPerms?: Record<string, Record<string, string[]>>
  // backup name -> emojis
  emojiBackups?: Record<string, { name: string; url: string }[]>
  // suggestion messageId -> { up:Set ids, down:Set ids } kept in memory; counts persisted
  suggestions?: Record<string, { guildId: string; up: string[]; down: string[] }>
  // guildId -> ticket system config
  tickets?: Record<string, TicketConfig>
  // channelId -> open ticket record
  openTickets?: Record<string, { guildId: string; openerId: string; claimedBy?: string | null }>
  // form id -> form definition
  forms?: Record<string, SvmForm>
  // guildId -> modmail config (presence of a record = enabled)
  modmail?: Record<string, { categoryId: string | null }>
  // modmail channelId -> { guildId, userId }
  openModmail?: Record<string, { guildId: string; userId: string }>
  // backup name -> full server snapshot
  serverBackups?: Record<string, ServerBackup>
  // pending lifts of temporary bans/mutes
  expiries?: SvmExpiry[]
}

interface SvmExpiry {
  path: string // the DELETE that lifts the sanction
  at: number
  reason: string
}

interface ServerBackup {
  name: string
  guildId: string
  at: number
  roles: { name: string; color: number; hoist: boolean; permissions: string; mentionable: boolean }[]
  channels: { name: string; type: number; topic: string | null; nsfw: boolean; parentName: string | null; bitrate?: number; userLimit?: number }[]
}

interface TicketConfig {
  categoryId: string | null
  supportRoleIds: string[]
  logChannelId: string | null
  counter: number
}

interface SvmForm {
  id: string
  guildId: string
  title: string
  logChannelId: string
  questions: string[]
}
interface Store {
  running: boolean
  bots: Record<string, PersistBot>
}

const emptyBot = (): PersistBot => ({ guilds: {}, sanctions: {} })
const DEFAULT_CONTROL = (): BotControl => ({ mainPrefix: '+', status: 'online', activityType: 'WATCHING', activityText: '', activityUrl: '' })

interface RoleMeta {
  id: string
  name: string
  perms: bigint
  managed: boolean
  position: number
}

const bhLink = (l: BotLink): BhLink => l

const iconUrl = (guildId: string, icon: string | null): string | null =>
  icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=32` : null

const parseDuration = (s: string): number | null => {
  const m = /^(\d+)\s*(s|m|h|d|w)$/i.exec((s || '').trim())
  if (!m) return null
  const n = Number(m[1])
  const unit = m[2].toLowerCase()
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 604_800_000
  return n * mult
}

// Safe arithmetic evaluator for the `calc` command. No eval: it tokenizes, then
// runs shunting-yard to RPN, so only numbers and + - * / % ^ with parentheses
// and unary +/- are ever computed. Any other character makes it return null.
const safeCalc = (input: string): number | null => {
  const src = (input || '').trim()
  if (!src || src.length > 200) return null
  const tokens: string[] = []
  const re = /\s*([0-9]*\.?[0-9]+|[-+*/%^()])/y
  let i = 0
  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++
      continue
    }
    re.lastIndex = i
    const mm = re.exec(src)
    if (!mm) return null
    tokens.push(mm[1])
    i = re.lastIndex
  }
  if (tokens.length === 0) return null
  const prec: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 }
  const out: string[] = []
  const ops: string[] = []
  let prev: 'num' | 'op' | '(' | ')' | null = null
  for (const tk of tokens) {
    if (/^[0-9.]/.test(tk)) {
      out.push(tk)
      prev = 'num'
    } else if (tk === '(') {
      ops.push(tk)
      prev = '('
    } else if (tk === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') out.push(ops.pop() as string)
      if (!ops.length) return null
      ops.pop()
      prev = ')'
    } else {
      let op = tk
      if ((op === '-' || op === '+') && (prev === null || prev === '(' || prev === 'op')) {
        ops.push('u' + op)
        prev = 'op'
        continue
      }
      while (ops.length && ops[ops.length - 1] !== '(') {
        const top = ops[ops.length - 1]
        const tp = top.startsWith('u') ? 4 : prec[top]
        const cp = prec[op]
        if (tp > cp || (tp === cp && op !== '^')) out.push(ops.pop() as string)
        else break
      }
      ops.push(op)
      prev = 'op'
    }
  }
  while (ops.length) {
    const o = ops.pop() as string
    if (o === '(') return null
    out.push(o)
  }
  const st: number[] = []
  for (const tk of out) {
    if (/^[0-9.]/.test(tk)) st.push(Number(tk))
    else if (tk === 'u-') {
      const a = st.pop()
      if (a === undefined) return null
      st.push(-a)
    } else if (tk === 'u+') {
      if (st.length === 0) return null
    } else {
      const b = st.pop()
      const a = st.pop()
      if (a === undefined || b === undefined) return null
      let r: number
      if (tk === '+') r = a + b
      else if (tk === '-') r = a - b
      else if (tk === '*') r = a * b
      else if (tk === '/') r = b === 0 ? NaN : a / b
      else if (tk === '%') r = b === 0 ? NaN : a % b
      else if (tk === '^') r = Math.pow(a, b)
      else return null
      st.push(r)
    }
  }
  if (st.length !== 1) return null
  return Number.isFinite(st[0]) ? Math.round(st[0] * 1e10) / 1e10 : null
}

// Pull user ids out of a parameter string: mentions or raw ids, several allowed
// when separated by ",," (the Crow Bots convention).
const parseTargets = (raw: string): string[] => {
  const out: string[] = []
  for (const piece of raw.split(',,')) {
    const m = /<@!?(\d+)>/.exec(piece) || /(\d{15,25})/.exec(piece)
    if (m && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

export function setupServerMod(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'servermod')
  const storePath = join(dir, 'store.json')

  // Holds the sanction deadlines: written atomically, and never replaced while
  // it cannot be read.
  const disk = documentFile<Partial<Store>>(storePath, {
    name: 'servermod',
    parse: (text) => parseObject(text, (o) => o.bots === undefined || (!!o.bots && typeof o.bots === 'object')),
    empty: () => ({})
  })
  const load = (): Store => {
    const raw = disk.load()
    return { running: !!raw.running, bots: (raw.bots ?? {}) as Record<string, PersistBot> }
  }
  let store = load()
  const persist = (): boolean => disk.save(store)

  // ---- runtime caches (not persisted) --------------------------------------
  const connected = new Set<string>()
  const linkByBot = new Map<string, { link: BhLink; detail: string | null }>()
  const guildsByBot = new Map<string, BotGuildInfo[]>()
  const rolesByGuild = new Map<string, Map<string, RoleMeta>>() // `${botId}:${guildId}`
  const ownerByGuild = new Map<string, string>()
  // automod runtime state, keyed `${botId}:${guildId}:${userId}`
  const msgTimes = new Map<string, number[]>()
  const strikeHits = new Map<string, number[]>() // timestamps, one per strike weight unit
  const lastPunish = new Map<string, number>() // highest punishment strike-threshold already applied
  // log runtime state
  const msgCache = new Map<string, { channelId: string; authorId: string; authorName: string; content: string }>() // messageId -> snapshot, for message log
  const voicePrev = new Map<string, string | null>() // `${botId}:${userId}` -> current voice channel
  // Guild-scoped voice occupancy, seeded from VOICE_STATE_UPDATE since connect:
  // `${botId}:${guildId}` -> userId -> channelId. Used by voicemove/bringall/cleanup.
  const voiceMembers = new Map<string, Map<string, string>>()
  const voiceOccupants = (botId: string, guildId: string, channelId: string): string[] => {
    const gm = voiceMembers.get(`${botId}:${guildId}`)
    if (!gm) return []
    return Array.from(gm.entries())
      .filter(([, ch]) => ch === channelId)
      .map(([uid]) => uid)
  }
  const memberPrev = new Map<string, { roles: Set<string>; premium: boolean }>() // `${botId}:${guildId}:${userId}` baseline for role/boost diff
  const announceCache = new Map<string, boolean>() // `${botId}:${channelId}` -> is an announcement channel (lazily fetched for autopublish)
  let currentBotId: string | null = null
  let logs: SvmLog[] = []

  const flog = moduleLog('servermod')
  const log = (level: SvmLogLevel, text: string, guild: string | null = null, guildId: string | null = null): void => {
    logs.push({ level, text, guild, at: Date.now() })
      notifyLog('servermod', level, text, guild, guildId ?? guild)
    if (logs.length > 400) logs = logs.slice(-300)
    flog.write(level === 'love' ? 'info' : level, guild ? `[${guild}] ${text}` : text)
    emit()
  }

  const botOf = (botId: string): PersistBot => {
    if (!store.bots[botId]) store.bots[botId] = emptyBot()
    return store.bots[botId]
  }
  // Merge stored config over current defaults, so configs saved by an older
  // version gain any new fields (automod, strike/punish) instead of undefined.
  const cfgOf = (botId: string, guildId: string): SvmGuildConfig => {
    const stored = botOf(botId).guilds[guildId]
    const base = SVM_DEFAULT_CONFIG(guildId)
    if (!stored) return base
    return {
      ...base,
      ...stored,
      strikeWeights: { ...base.strikeWeights, ...(stored.strikeWeights ?? {}) },
      punishments: stored.punishments ?? base.punishments,
      raid: { ...base.raid, ...(stored.raid ?? {}) },
      raidPunish: { ...base.raidPunish, ...(stored.raidPunish ?? {}) }
    }
  }

  // A bot runs only when the subsystem is on AND this bot is individually enabled.
  const botEnabled = (botId: string): boolean => store.bots[botId]?.enabled !== false
  /** Nothing scheduled goes out for a bot that is switched off. */
  const botLive = (botId: string): boolean => store.running && botEnabled(botId)

  // ---- public state ---------------------------------------------------------
  const publicBot = (b: { id: string; label: string; botName: string | null; botAvatar: string | null }): SvmBot => {
    const ls = linkByBot.get(b.id)
    const on = botEnabled(b.id)
    return {
      id: b.id,
      label: b.label,
      botName: b.botName,
      botAvatar: b.botAvatar,
      link: store.running && on ? ls?.link ?? 'connecting' : 'offline',
      detail: ls?.detail ?? null,
      guildCount: guildsByBot.get(b.id)?.length ?? 0,
      enabled: on
    }
  }

  const state = (): SvmState => {
    const vault = listBots()
    if (!currentBotId && vault.length) currentBotId = vault[0].id
    const cur = currentBotId
    const guilds: SvmGuild[] = cur
      ? (guildsByBot.get(cur) ?? []).map((g) => ({ id: g.id, name: g.name, icon: iconUrl(g.id, g.icon), memberCount: g.memberCount }))
      : []
    const configs: SvmGuildConfig[] = cur ? Object.values(botOf(cur).guilds) : []
    return {
      running: store.running,
      encryptionOk: true,
      bots: vault.map(publicBot),
      currentBotId: cur,
      guilds,
      configs,
      logs: logs.slice(-300)
    }
  }

  const emit = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(SVM.event, state())
    botRegistry.touch()
  }

  // ---- Discord REST ---------------------------------------------------------
  const rest = async (botId: string, path: string, init?: { method?: string; body?: unknown; reason?: string }): Promise<Response | null> => {
    const token = revealBot(botId)
    if (!token) return null
    const headers: Record<string, string> = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' }
    if (init?.reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(init.reason.slice(0, 400))
    const method = init?.method ?? 'GET'
    return fetch(`${DISCORD_API}${path}`, {
      method,
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
    })
  }

  // ---- temporary sanctions --------------------------------------------------
  // The deadline is persisted (the DELETE to run when it passes) so it survives a
  // restart; the timers only exist while the bot's moderation is running.
  const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>() // `${botId} ${path}`
  // Short-lived timers (progress bar, delayed command deletion), dropped on stop.
  const oneShots = new Set<ReturnType<typeof setTimeout>>()
  const later = (fn: () => void, ms: number): void => {
    const t = setTimeout(() => {
      oneShots.delete(t)
      fn()
    }, ms)
    oneShots.add(t)
  }
  const disarmExpiry = (botId: string, path: string): void => {
    const key = `${botId} ${path}`
    clearTimeout(expiryTimers.get(key))
    expiryTimers.delete(key)
  }
  const findExpiry = (botId: string, path: string): SvmExpiry | undefined => store.bots[botId]?.expiries?.find((e) => e.path === path)
  // Removes that very record only: a late response never touches a newer deadline.
  const dropExpiry = (botId: string, x: SvmExpiry | undefined): void => {
    const b = store.bots[botId]
    if (!x || !b?.expiries?.includes(x)) return
    disarmExpiry(botId, x.path)
    b.expiries = b.expiries.filter((e) => e !== x)
    persist()
  }
  // For an explicit lift or a sanction: once Discord has applied it, it decides the
  // deadline (`temp` sets one, otherwise none holds). Commands on one target can
  // answer out of order, so the newest one sent and applied wins.
  let sentSeq = 0
  const appliedSeq = new Map<string, number>() // `${botId} ${path}`
  async function settle(
    botId: string,
    path: string,
    init: { method: string; body?: unknown; reason?: string },
    temp?: { durationMs: number; reason: string }
  ): Promise<Response | null> {
    const seq = ++sentSeq
    const r = await rest(botId, path, init)
    if (!r || !(r.ok || (init.method === 'DELETE' && r.status === 404))) return r
    const key = `${botId} ${path}`
    if ((appliedSeq.get(key) ?? 0) > seq) return r
    appliedSeq.set(key, seq)
    if (temp) addExpiry(botId, path, temp.durationMs, temp.reason)
    else dropExpiry(botId, findExpiry(botId, path))
    return r
  }
  const fireExpiry = async (botId: string, x: SvmExpiry): Promise<void> => {
    if (findExpiry(botId, x.path) !== x) return
    const res = await rest(botId, x.path, { method: 'DELETE', reason: x.reason }).catch(() => null)
    if (findExpiry(botId, x.path) !== x) return // lifted or renewed meanwhile
    if (res && (res.ok || res.status === 404)) return dropExpiry(botId, x)
    // Keep the record: retry soon on network trouble, later on a refusal (token or permission).
    const transient = !res || res.status === 429 || res.status >= 500
    if (!transient) log('warn', `${x.reason} : levée refusée (${res.status}), nouvel essai dans 15 min`)
    const key = `${botId} ${x.path}`
    if (!expiryTimers.has(key)) return // moderation stopped meanwhile
    clearTimeout(expiryTimers.get(key))
    expiryTimers.set(key, setTimeout(() => void fireExpiry(botId, x), transient ? 60_000 : 15 * 60_000))
  }
  function armExpiry(botId: string, x: SvmExpiry): void {
    disarmExpiry(botId, x.path)
    if (!store.running || !botEnabled(botId)) return
    const delay = Math.max(0, x.at - Date.now())
    // setTimeout caps around 24.8 days; re-arm beyond that.
    expiryTimers.set(
      `${botId} ${x.path}`,
      delay > 2_000_000_000 ? setTimeout(() => armExpiry(botId, x), 2_000_000_000) : setTimeout(() => void fireExpiry(botId, x), delay)
    )
  }
  const addExpiry = (botId: string, path: string, durationMs: number, reason: string): void => {
    const b = botOf(botId)
    const x: SvmExpiry = { path, at: Date.now() + durationMs, reason }
    b.expiries = [...(b.expiries ?? []).filter((e) => e.path !== path), x]
    persist()
    armExpiry(botId, x)
  }

  // Command feedback is wrapped in a tidy branded embed, colour-coded from the
  // leading glyph (green = done, red = refused/blocked, amber = usage/warning,
  // violet = neutral/info). Markdown, code and <@mentions> render inside an
  // embed just as in plain text, and allowed_mentions still suppresses pings.
  const BRAND_FOOTER = 'Darling • Gestion'
  // The bot's own name + avatar, for the embed author line. Falls back to a
  // plain brand label until the gateway READY has delivered the self user.
  const botAuthor = (botId: string): { name: string; icon_url?: string } => {
    const self = botHub.selfOf(botId)
    if (!self) return { name: BRAND_FOOTER }
    if (self.avatar) {
      const ext = self.avatar.startsWith('a_') ? 'gif' : 'png'
      return { name: self.username, icon_url: `https://cdn.discordapp.com/avatars/${self.id}/${self.avatar}.${ext}?size=128` }
    }
    return { name: self.username }
  }
  // A short status header (title) chosen from the leading glyph, so a one-line
  // confirmation reads as a titled card with a roomy body, not a cramped line.
  const replyEmbedBody = (botId: string, content: string): Record<string, unknown> => {
    const t = content.trim()
    let color = 0x8b5cf6 // violet, the suite accent
    let title = 'ℹ️  Information'
    if (/^(✅|👍|🎉|💜|♻️|🔓|🟢)/u.test(t)) {
      color = 0x22c55e
      title = '✅  Terminé'
    } else if (/^(❌|⛔|🚫|🔨|👢|🔴)/u.test(t)) {
      color = 0xf43f5e
      title = '⛔  Action refusée'
    } else if (/^(⚠️|ℹ️|📋|📝)/u.test(t) || /^(usage|utilisation)\s*:/i.test(t)) {
      color = 0xf59e0b
      title = /^(usage|utilisation)\s*:/i.test(t) ? '⚠️  Comment l’utiliser' : '⚠️  À noter'
    }
    // Drop a leading status glyph from the body so it isn't echoed under the title.
    const body = t.replace(/^(✅|👍|🎉|💜|♻️|🔓|🟢|❌|⛔|🚫|🔨|👢|🔴|⚠️|ℹ️|📋|📝)\s*/u, '').trim()
    return {
      author: botAuthor(botId),
      title,
      description: (body || t).slice(0, 4000),
      color,
      footer: { text: BRAND_FOOTER },
      timestamp: new Date().toISOString()
    }
  }
  const reply = async (botId: string, channelId: string, content: string): Promise<void> => {
    try {
      const res = await rest(botId, `/channels/${channelId}/messages`, {
        method: 'POST',
        body: { embeds: [replyEmbedBody(botId, content)], allowed_mentions: { parse: [] } }
      })
      // Fall back to plain text if the embed is refused (e.g. no Embed Links perm).
      if (res && !res.ok) {
        await rest(botId, `/channels/${channelId}/messages`, {
          method: 'POST',
          body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } }
        })
      }
    } catch {
      /* ignore */
    }
  }

  // Fetch owner + roles for a guild once, so permissions can be resolved.
  const ensureGuildMeta = async (botId: string, guildId: string): Promise<void> => {
    const key = `${botId}:${guildId}`
    if (rolesByGuild.has(key) && ownerByGuild.has(key)) return
    try {
      const gr = await rest(botId, `/guilds/${guildId}`)
      if (gr && gr.ok) {
        const g = (await gr.json()) as { owner_id?: string }
        if (g.owner_id) ownerByGuild.set(key, g.owner_id)
      }
      const rr = await rest(botId, `/guilds/${guildId}/roles`)
      if (rr && rr.ok) {
        const roles = (await rr.json()) as { id: string; name: string; permissions: string; managed: boolean; position: number }[]
        const map = new Map<string, RoleMeta>()
        for (const r of roles) map.set(r.id, { id: r.id, name: r.name, perms: BigInt(r.permissions || '0'), managed: !!r.managed, position: r.position })
        rolesByGuild.set(key, map)
      }
    } catch {
      /* leave uncached; permission check will be conservative */
    }
  }

  // Commands run from the app's dashboard console carry full authority: they are
  // issued by the bot's owner through a trusted IPC, never from Discord chat.
  const consoleIds = new Set<string>()
  const canModerate = (botId: string, guildId: string, m: BotMessage): boolean => {
    if (consoleIds.has(m.id)) return true
    const key = `${botId}:${guildId}`
    if (ownerByGuild.get(key) === m.authorId) return true
    const cfg = cfgOf(botId, guildId)
    if (m.memberRoleIds.some((r) => cfg.modRoleIds.includes(r))) return true
    const roles = rolesByGuild.get(key)
    if (roles) {
      for (const rid of [...m.memberRoleIds, guildId]) {
        const rm = roles.get(rid)
        if (rm && (rm.perms & PERM_ADMIN) === PERM_ADMIN) return true
      }
    }
    return false
  }

  const resolveRole = (botId: string, guildId: string, token: string): RoleMeta | null => {
    const roles = rolesByGuild.get(`${botId}:${guildId}`)
    if (!roles) return null
    const mention = /<@&(\d+)>/.exec(token)
    if (mention) return roles.get(mention[1]) ?? null
    if (/^\d{15,25}$/.test(token)) return roles.get(token) ?? null
    const low = token.trim().toLowerCase()
    for (const r of roles.values()) if (r.name.toLowerCase() === low) return r
    return null
  }

  // ---- sanctions casier -----------------------------------------------------
  const addSanction = (botId: string, guildId: string, s: Omit<SvmSanction, 'id' | 'at'>): void => {
    const b = botOf(botId)
    if (!b.sanctions[guildId]) b.sanctions[guildId] = {}
    const list = b.sanctions[guildId][s.targetId] ?? []
    list.push({ ...s, id: randomUUID(), at: Date.now() })
    b.sanctions[guildId][s.targetId] = list.slice(-100)
    persist()
  }
  const sanctionsOf = (botId: string, guildId: string, userId: string): SvmSanction[] => botOf(botId).sanctions[guildId]?.[userId] ?? []

  const logSanction = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, kind: SvmSanctionKind, targetId: string, modId: string, modName: string, reason: string | null): Promise<void> => {
    addSanction(botId, guildId, { kind, targetId, targetName: targetId, modId, modName, reason })
    log('ok', `${kind} ${targetId}${reason ? ` · ${reason}` : ''} (par ${modName})`, guildName, guildId)
    if (cfg.logChannelId) {
      await reply(botId, cfg.logChannelId, `🛡️ **${kind.toUpperCase()}** <@${targetId}> par <@${modId}>${reason ? ` · ${reason}` : ''}`)
    }
  }

  const patchCfg = (botId: string, guildId: string, patch: Partial<SvmGuildConfig>): void => {
    const b = botOf(botId)
    b.guilds[guildId] = { ...cfgOf(botId, guildId), ...patch, guildId }
    persist()
    emit()
  }

  // ---- automod + strike -> punish ------------------------------------------
  const keyU = (botId: string, guildId: string, userId: string): string => `${botId}:${guildId}:${userId}`

  const autoLog = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, kind: SvmSanctionKind, userId: string, reason: string): Promise<void> => {
    addSanction(botId, guildId, { kind, targetId: userId, targetName: userId, modId: 'automod', modName: 'AutoMod', reason })
    log('warn', `AutoMod ${kind} <@${userId}> · ${reason}`, guildName, guildId)
    if (cfg.logChannelId) await reply(botId, cfg.logChannelId, `🤖 **AutoMod ${kind.toUpperCase()}** <@${userId}> · ${reason}`)
  }

  const applyAction = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, userId: string, action: SvmPunishment['action'], durationMs: number | null, reason: string): Promise<void> => {
    if (action === 'kick') {
      const r = await rest(botId, `/guilds/${guildId}/members/${userId}`, { method: 'DELETE', reason })
      if (r && r.ok) await autoLog(botId, guildId, guildName, cfg, 'kick', userId, reason)
    } else if (action === 'ban') {
      const r = await settle(botId, `/guilds/${guildId}/bans/${userId}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason }, durationMs ? { durationMs, reason: 'ban auto expiré' } : undefined)
      if (r && r.ok) {
        await autoLog(botId, guildId, guildName, cfg, 'ban', userId, reason)
      }
    } else {
      const ms = Math.min(durationMs ?? MAX_TIMEOUT_MS, MAX_TIMEOUT_MS)
      if (cfg.useTimeout || !cfg.muteRoleId) {
        const until = new Date(Date.now() + ms).toISOString()
        await rest(botId, `/guilds/${guildId}/members/${userId}`, { method: 'PATCH', body: { communication_disabled_until: until }, reason })
      } else {
        const r = await settle(botId, `/guilds/${guildId}/members/${userId}/roles/${cfg.muteRoleId}`, { method: 'PUT', reason }, durationMs ? { durationMs, reason: 'mute auto expiré' } : undefined)
      }
      await autoLog(botId, guildId, guildName, cfg, 'mute', userId, reason)
    }
  }

  const addStrikes = (key: string, weight: number, windowMs: number): number => {
    const now = Date.now()
    const arr = (strikeHits.get(key) ?? []).filter((t) => now - t < windowMs)
    for (let i = 0; i < Math.max(1, weight); i++) arr.push(now)
    strikeHits.set(key, arr)
    return arr.length
  }

  const evalPunish = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, userId: string, count: number): Promise<void> => {
    const ladder = [...cfg.punishments].sort((a, b) => a.strikes - b.strikes)
    let chosen: SvmPunishment | null = null
    for (const p of ladder) if (count >= p.strikes) chosen = p
    if (!chosen) return
    const key = keyU(botId, guildId, userId)
    if ((lastPunish.get(key) ?? 0) >= chosen.strikes) return
    lastPunish.set(key, chosen.strikes)
    await applyAction(botId, guildId, guildName, cfg, userId, chosen.action, chosen.durationMs, `${count} strikes`)
  }

  const runAutomod = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, m: BotMessage): Promise<void> => {
    // Per-channel overrides win over the guild default (true = force on, false = force off).
    const spamOn = cfg.antispamOverrides?.[m.channelId] ?? cfg.antispam
    const linkOn = cfg.antilinkOverrides?.[m.channelId] ?? cfg.antilink
    if (!(spamOn || linkOn || cfg.antimassmention || cfg.antibadword)) return
    await ensureGuildMeta(botId, guildId)
    if (canModerate(botId, guildId, m)) return // staff are exempt

    let violated: { kind: 'spam' | 'link' | 'mention' | 'badword'; weight: number; label: string } | null = null
    if (linkOn) {
      const invite = /(discord\.gg\/|discord(app)?\.com\/invite\/)/i
      const anyUrl = /(https?:\/\/|www\.)/i
      if ((cfg.antilinkMode === 'all' ? anyUrl : invite).test(m.content)) violated = { kind: 'link', weight: cfg.strikeWeights.link, label: 'lien interdit' }
    }
    if (!violated && cfg.antimassmention) {
      const n = m.mentionIds.length + (m.mentionEveryone ? 1 : 0)
      if (n >= cfg.antimassmentionCount) violated = { kind: 'mention', weight: cfg.strikeWeights.mention, label: 'spam de mentions' }
    }
    if (!violated && cfg.antibadword && cfg.badwords.length) {
      const low = m.content.toLowerCase()
      if (cfg.badwords.some((w) => w && low.includes(w.toLowerCase()))) violated = { kind: 'badword', weight: cfg.strikeWeights.badword, label: 'mot interdit' }
    }
    if (!violated && spamOn) {
      const key = keyU(botId, guildId, m.authorId)
      const now = Date.now()
      const w = cfg.antispamWindow * 1000
      const arr = (msgTimes.get(key) ?? []).filter((t) => now - t < w)
      arr.push(now)
      msgTimes.set(key, arr)
      if (arr.length > cfg.antispamCount) violated = { kind: 'spam', weight: cfg.strikeWeights.spam, label: 'spam' }
    }
    if (!violated) return
    await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE', reason: `automod ${violated.kind}` }).catch(() => null)
    const count = addStrikes(keyU(botId, guildId, m.authorId), violated.weight, cfg.strikeWindow * 1000)
    log('warn', `AutoMod ${violated.label} de ${m.authorName} (${count} strikes)`, guildName, guildId)
    await evalPunish(botId, guildId, guildName, cfg, m.authorId, count)
  }

  const onoff = (tok: string | undefined): boolean | null => {
    const t = (tok || '').toLowerCase()
    if (t === 'on' || t === 'true' || t === 'oui') return true
    if (t === 'off' || t === 'false' || t === 'non') return false
    return null
  }

  const levelTok = (tok: string | undefined): SvmGuardLevel | null => {
    const t = (tok || '').toLowerCase()
    return t === 'off' || t === 'on' || t === 'max' ? (t as SvmGuardLevel) : null
  }

  // ---- antiraid -------------------------------------------------------------
  // Maps a Discord audit-log action type to the protection that watches it.
  const RAID_FN_OF: Record<number, SvmRaidFn> = {
    1: 'antiupdate',
    10: 'antichannel',
    11: 'antichannel',
    12: 'antichannel',
    13: 'antichannel',
    14: 'antichannel',
    15: 'antichannel',
    30: 'antirole',
    31: 'antirole',
    32: 'antirole',
    50: 'antiwebhook',
    51: 'antiwebhook',
    52: 'antiwebhook',
    20: 'antiban',
    22: 'antiban',
    23: 'antiunban',
    27: 'antideco',
    28: 'antibot'
  }

  // Rolling-window counters for the rate-limited protections and join waves.
  const rateHits = new Map<string, number[]>()
  const bumpRate = (key: string, windowMs: number, limit: number): boolean => {
    const now = Date.now()
    const arr = (rateHits.get(key) ?? []).filter((t) => now - t < windowMs)
    arr.push(now)
    rateHits.set(key, arr)
    return arr.length > limit
  }

  const guildNameOf = (botId: string, guildId: string): string | null =>
    guildsByBot.get(botId)?.find((g) => g.id === guildId)?.name ?? null

  // Account creation time from a user snowflake (Discord epoch 2015-01-01).
  const snowflakeTime = (id: string): number => {
    try {
      return Number((BigInt(id) >> 22n) + 1420070400000n)
    } catch {
      return Date.now()
    }
  }

  const raidLog = async (botId: string, guildId: string, guildName: string | null, cfg: SvmGuildConfig, text: string): Promise<void> => {
    log('warn', `Antiraid · ${text}`, guildName, guildId)
    if (cfg.raidLogChannelId) {
      const ping = cfg.raidPingRoleIds.map((r) => `<@&${r}>`).join(' ')
      try {
        await rest(botId, `/channels/${cfg.raidLogChannelId}/messages`, {
          method: 'POST',
          body: { content: `${ping} 🚨 ${text}`.trim().slice(0, 1900), allowed_mentions: { parse: ['roles'] } }
        })
      } catch {
        /* ignore */
      }
    }
  }

  // Is this member shielded from a protection? "max" level ignores the whitelist.
  const isExemptRaid = async (botId: string, guildId: string, userId: string, cfg: SvmGuildConfig, level: SvmGuardLevel): Promise<boolean> => {
    if (level === 'max') return false
    if (cfg.whitelistIds.includes(userId)) return true
    try {
      const mr = await rest(botId, `/guilds/${guildId}/members/${userId}`)
      if (mr && mr.ok) {
        const mem = (await mr.json()) as { roles?: string[] }
        if ((mem.roles ?? []).some((r) => cfg.whitelistIds.includes(r))) return true
      }
    } catch {
      /* treat as not exempt */
    }
    return false
  }

  // Punish the member who tripped a protection (derank / kick / ban).
  const raidPunishMember = async (botId: string, guildId: string, guildName: string | null, userId: string, action: SvmRaidAction): Promise<void> => {
    try {
      if (action === 'ban') {
        await settle(botId, `/guilds/${guildId}/bans/${userId}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: 'antiraid' })
      } else if (action === 'kick') {
        await rest(botId, `/guilds/${guildId}/members/${userId}`, { method: 'DELETE', reason: 'antiraid' })
      } else {
        const mr = await rest(botId, `/guilds/${guildId}/members/${userId}`)
        if (mr && mr.ok) {
          const mem = (await mr.json()) as { roles: string[] }
          const roles = rolesByGuild.get(`${botId}:${guildId}`)
          const noderank = cfgOf(botId, guildId).noderankRoleIds
          const keep = mem.roles.filter((rid) => roles?.get(rid)?.managed || noderank.includes(rid))
          await rest(botId, `/guilds/${guildId}/members/${userId}`, { method: 'PATCH', body: { roles: keep }, reason: 'antiraid derank' })
        }
      }
    } catch {
      log('error', `punition antiraid ${action} ${userId} échouée`, guildName, guildId)
    }
  }

  // Revert the action when it is cleanly reversible (fresh create / (un)ban / bot add).
  const revertAudit = async (botId: string, e: BotAuditEntry): Promise<void> => {
    if (!e.targetId) return
    try {
      if (e.actionType === 10) await rest(botId, `/channels/${e.targetId}`, { method: 'DELETE', reason: 'antiraid' })
      else if (e.actionType === 30) await rest(botId, `/guilds/${e.guildId}/roles/${e.targetId}`, { method: 'DELETE', reason: 'antiraid' })
      else if (e.actionType === 50) await rest(botId, `/webhooks/${e.targetId}`, { method: 'DELETE', reason: 'antiraid' })
      else if (e.actionType === 22) await rest(botId, `/guilds/${e.guildId}/bans/${e.targetId}`, { method: 'DELETE', reason: 'antiraid: ban annulé' })
      else if (e.actionType === 23) await rest(botId, `/guilds/${e.guildId}/bans/${e.targetId}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: 'antiraid: unban annulé' })
      else if (e.actionType === 28) await rest(botId, `/guilds/${e.guildId}/members/${e.targetId}`, { method: 'DELETE', reason: 'antiraid: bot retiré' })
    } catch {
      /* best-effort revert */
    }
  }

  const handleAudit = async (botId: string, e: BotAuditEntry): Promise<void> => {
    const cfg = cfgOf(botId, e.guildId)
    if (!cfg.enabled) return
    const guildName = guildNameOf(botId, e.guildId)

    // Modlog: report the moderation action (whoever did it), independent of antiraid.
    if (cfg.modLogChannelId) {
      const label = MODLOG_LABEL[e.actionType]
      if (label) {
        const parts: string[] = []
        if (e.userId) parts.push(`**Par :** <@${e.userId}>`)
        if (e.targetId) parts.push(`**Cible :** <@${e.targetId}> (\`${e.targetId}\`)`)
        if (e.reason) parts.push(`**Raison :** ${e.reason}`)
        await postEmbed(botId, cfg.modLogChannelId, label, parts.join('\n') || '-')
      }
    }

    // Blacklist-rank: a listed member must never gain roles.
    if (e.actionType === 25 && cfg.blrank !== 'off' && e.targetId && cfg.blrankIds.includes(e.targetId)) {
      await ensureGuildMeta(botId, e.guildId)
      await raidPunishMember(botId, e.guildId, guildName, e.targetId, 'derank')
      await raidLog(botId, e.guildId, guildName, cfg, `blacklist rank : rôles retirés à <@${e.targetId}>`)
      return
    }

    const fn = RAID_FN_OF[e.actionType]
    if (!fn) return
    const level = cfg.raid[fn]
    if (level === 'off') return
    // antirole "danger" scope ignores plain role updates (rename/colour).
    if (fn === 'antirole' && cfg.antiroleScope === 'danger' && e.actionType === 31) return
    const uid = e.userId
    if (!uid) return
    const self = botHub.selfOf(botId)
    if (self && uid === self.id) return
    await ensureGuildMeta(botId, e.guildId)
    if (ownerByGuild.get(`${botId}:${e.guildId}`) === uid) return
    if (await isExemptRaid(botId, e.guildId, uid, cfg, level)) return

    // Rate-limited protections only trip once the threshold is exceeded.
    if (fn === 'antiban' && !bumpRate(`${botId}:${e.guildId}:antiban:${uid}`, cfg.antibanWindow * 1000, cfg.antibanCount)) return
    if (fn === 'antideco' && !bumpRate(`${botId}:${e.guildId}:antideco:${uid}`, cfg.antidecoWindow * 1000, cfg.antidecoCount)) return

    await revertAudit(botId, e)
    await raidPunishMember(botId, e.guildId, guildName, uid, cfg.raidPunish[fn])
    await raidLog(botId, e.guildId, guildName, cfg, `${fn} déclenché par <@${uid}> (punition ${cfg.raidPunish[fn]})`)
  }

  const handleMemberAdd = async (botId: string, mem: BotMemberAdd): Promise<void> => {
    const cfg = cfgOf(botId, mem.guildId)
    if (!cfg.enabled) return
    const guildName = guildNameOf(botId, mem.guildId)
    if (await enforceBlacklistJoin(botId, mem.guildId, mem.userId)) {
      await raidLog(botId, mem.guildId, guildName, cfg, `blacklist : ${mem.globalName ?? mem.username} banni à l'arrivée`)
      return
    }
    const name = mem.globalName ?? mem.username
    const kick = async (why: string): Promise<void> => {
      await rest(botId, `/guilds/${mem.guildId}/members/${mem.userId}`, { method: 'DELETE', reason: why })
      await raidLog(botId, mem.guildId, guildName, cfg, `${why} : ${name} (${mem.userId}) expulsé`)
    }
    if (cfg.creationLimitMs && Date.now() - snowflakeTime(mem.userId) < cfg.creationLimitMs) {
      await kick('compte trop récent')
      return
    }
    if (cfg.antitokenLock) {
      await kick('serveur verrouillé')
      return
    }
    if (cfg.antitoken && bumpRate(`${botId}:${mem.guildId}:antitoken`, cfg.antitokenWindow * 1000, cfg.antitokenCount)) {
      await kick('antitoken : vague de connexions')
      return
    }
    // join settings: autorole, welcome message, welcome DM.
    if (cfg.joinRoleIds?.length) {
      for (const rid of cfg.joinRoleIds) await rest(botId, `/guilds/${mem.guildId}/members/${mem.userId}/roles/${rid}`, { method: 'PUT', reason: 'autorole' }).catch(() => {})
    }
    if (cfg.joinChannelId && cfg.joinMessage) {
      await reply(botId, cfg.joinChannelId, fillPlaceholders(cfg.joinMessage, mem.userId, name, guildName, mem.memberCount))
    }
    if (cfg.joinDm) await sendDm(botId, mem.userId, fillPlaceholders(cfg.joinDm, mem.userId, name, guildName, mem.memberCount))
  }

  // Substitutes {user} {username} {server} {count} in join/leave templates.
  const fillPlaceholders = (tpl: string, userId: string, username: string, guildName: string | null, count: number | null): string =>
    tpl
      .replace(/\{user\}/g, `<@${userId}>`)
      .replace(/\{username\}/g, username)
      .replace(/\{server\}/g, guildName ?? '')
      .replace(/\{count\}/g, count != null ? String(count) : '')

  // Opens a DM channel with a user and sends one message; errors are swallowed.
  const sendDm = async (botId: string, userId: string, content: string): Promise<void> => {
    try {
      const cr = await rest(botId, '/users/@me/channels', { method: 'POST', body: { recipient_id: userId } })
      if (!cr || !cr.ok) return
      const ch = (await cr.json()) as { id: string }
      await rest(botId, `/channels/${ch.id}/messages`, { method: 'POST', body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } } })
    } catch {
      /* ignore */
    }
  }

  const handleMemberRemove = async (botId: string, mem: BotMemberRemove): Promise<void> => {
    const cfg = cfgOf(botId, mem.guildId)
    if (!cfg.enabled || !cfg.leaveChannelId || !cfg.leaveMessage) return
    const guildName = guildNameOf(botId, mem.guildId)
    await reply(botId, cfg.leaveChannelId, fillPlaceholders(cfg.leaveMessage, mem.userId, mem.username, guildName, null))
  }

  // ---- logs -----------------------------------------------------------------
  const EMBED_COLOR = 0x8b5cf6
  type EmbedField = { name: string; value: string; inline?: boolean }
  type EmbedExtra = { fields?: EmbedField[]; thumbnail?: string }
  const postEmbed = async (
    botId: string,
    channelId: string,
    title: string,
    desc: string,
    color = EMBED_COLOR,
    extra?: EmbedExtra
  ): Promise<void> => {
    try {
      const embed: Record<string, unknown> = {
        author: botAuthor(botId),
        title: title.slice(0, 250),
        color,
        footer: { text: BRAND_FOOTER },
        timestamp: new Date().toISOString()
      }
      if (desc) embed.description = desc.slice(0, 4000)
      if (extra?.fields?.length)
        embed.fields = extra.fields.slice(0, 25).map((f) => ({ name: f.name.slice(0, 256), value: f.value.slice(0, 1024) || '\u200b', inline: f.inline ?? false }))
      if (extra?.thumbnail) embed.thumbnail = { url: extra.thumbnail }
      await rest(botId, `/channels/${channelId}/messages`, {
        method: 'POST',
        body: { embeds: [embed], allowed_mentions: { parse: [] } }
      })
    } catch {
      /* ignore */
    }
  }

  // Human-readable label for the moderation actions a modlog reports.
  const MODLOG_LABEL: Record<number, string> = {
    20: '👢 Expulsion',
    22: '🔨 Bannissement',
    23: '♻️ Débannissement',
    24: '✏️ Membre modifié',
    25: '🎭 Rôles d’un membre modifiés',
    10: '➕ Salon créé',
    12: '➖ Salon supprimé',
    30: '➕ Rôle créé',
    32: '➖ Rôle supprimé',
    40: '📨 Invitation créée',
    72: '🗑️ Message supprimé (modération)',
    73: '🧹 Messages supprimés en masse'
  }

  const cacheMsg = (m: BotMessage): void => {
    msgCache.set(m.id, { channelId: m.channelId, authorId: m.authorId, authorName: m.authorName, content: m.content })
    if (msgCache.size > 5000) {
      const first = msgCache.keys().next().value
      if (first) msgCache.delete(first)
    }
  }

  const handleMessageDelete = async (botId: string, del: BotMessageDelete): Promise<void> => {
    if (!del.guildId) return
    const cached = msgCache.get(del.id)
    if (cached) {
      snipeByChannel.set(del.channelId, { authorName: cached.authorName, content: cached.content, at: Date.now() })
      msgCache.delete(del.id)
    }
    const cfg = cfgOf(botId, del.guildId)
    if (!cfg.enabled || !cfg.messageLogChannelId) return
    if (cfg.noLogChannelIds.includes(del.channelId)) {
      if (cfg.messageLogVerbose) log('info', `suppr. ignorée : salon <#${del.channelId}> exclu`, guildNameOf(botId, del.guildId), del.guildId)
      return
    }
    // MESSAGE_DELETE carries no author, so we can only identify the message from
    // our own cache, which holds human messages only (bots are skipped at create
    // time). A cache miss therefore means a bot message, or one posted before the
    // bot started / since evicted: log only what we actually saw, so deleting a
    // bot card never produces an "inconnu" entry. Mirrors discord.py, whose
    // on_message_delete fires for cached messages only.
    if (!cached) {
      if (cfg.messageLogVerbose) log('info', `suppr. ignorée : message non vu (bot, ou antérieur au démarrage)`, guildNameOf(botId, del.guildId), del.guildId)
      return
    }
    const who = `<@${cached.authorId}>`
    const body = cached.content ? `>>> ${cached.content.slice(0, 1800)}` : '*(contenu vide)*'
    await postEmbed(botId, cfg.messageLogChannelId, '🗑️ Message supprimé', body, 0xf43f5e, {
      fields: [
        { name: 'Auteur', value: who, inline: true },
        { name: 'Salon', value: `<#${del.channelId}>`, inline: true }
      ]
    })
  }

  const handleMessageUpdate = async (botId: string, upd: BotMessageUpdate): Promise<void> => {
    if (!upd.guildId || !upd.content) return
    const cfg = cfgOf(botId, upd.guildId)
    if (!cfg.enabled || !cfg.messageLogChannelId) return
    // A bot's own messages fire MESSAGE_UPDATE when their embeds/components
    // resolve as a channel loads: that was the edit-log flood on channel open.
    // Skip bot authors, same default as message creation.
    if (upd.authorBot) {
      if (cfg.messageLogVerbose) log('info', `édition ignorée : auteur bot (carte qui se charge)`, guildNameOf(botId, upd.guildId), upd.guildId)
      return
    }
    if (cfg.noLogChannelIds.includes(upd.channelId)) {
      if (cfg.messageLogVerbose) log('info', `édition ignorée : salon <#${upd.channelId}> exclu`, guildNameOf(botId, upd.guildId), upd.guildId)
      return
    }
    const cached = msgCache.get(upd.id)
    if (cached && cached.content === upd.content) {
      if (cfg.messageLogVerbose) log('info', `édition ignorée : contenu inchangé`, guildNameOf(botId, upd.guildId), upd.guildId)
      return
    }
    const before = cached?.content ? cached.content.slice(0, 900) : '*(non mis en cache)*'
    if (cached) cached.content = upd.content
    const who = upd.authorId ? `<@${upd.authorId}>` : cached ? `<@${cached.authorId}>` : 'inconnu'
    await postEmbed(botId, cfg.messageLogChannelId, '✏️ Message édité', '', 0xf59e0b, {
      fields: [
        { name: 'Auteur', value: who, inline: true },
        { name: 'Salon', value: `<#${upd.channelId}>`, inline: true },
        { name: 'Avant', value: before, inline: false },
        { name: 'Après', value: upd.content.slice(0, 900), inline: false }
      ]
    })
  }

  const handleVoiceState = async (botId: string, vs: BotVoiceState): Promise<void> => {
    if (!vs.guildId) return
    const key = `${botId}:${vs.userId}`
    const prev = voicePrev.get(key) ?? null
    voicePrev.set(key, vs.channelId)
    const gk = `${botId}:${vs.guildId}`
    let gm = voiceMembers.get(gk)
    if (!gm) {
      gm = new Map()
      voiceMembers.set(gk, gm)
    }
    if (vs.channelId) gm.set(vs.userId, vs.channelId)
    else gm.delete(vs.userId)
    if (prev === vs.channelId) return
    const cfg = cfgOf(botId, vs.guildId)
    if (!cfg.enabled) return

    // tempvoc: leaving a temp channel may empty it; joining the hub spawns one.
    if (prev && tempChannels.has(prev)) {
      const occ = tempChannels.get(prev) as Set<string>
      occ.delete(vs.userId)
      if (occ.size === 0) {
        tempChannels.delete(prev)
        await rest(botId, `/channels/${prev}`, { method: 'DELETE', reason: 'tempvoc vide' }).catch(() => null)
      }
    }
    if (cfg.tempvocHubId && vs.channelId === cfg.tempvocHubId) {
      try {
        const gr = await rest(botId, `/guilds/${vs.guildId}/channels/${vs.channelId}`)
        const parent = gr && gr.ok ? ((await gr.json()) as { parent_id?: string }).parent_id : undefined
        const cr = await rest(botId, `/guilds/${vs.guildId}/channels`, { method: 'POST', body: { name: `🔊 Salon de ${vs.userId}`.slice(0, 90), type: 2, parent_id: parent ?? null }, reason: 'tempvoc' })
        if (cr && cr.ok) {
          const ch = (await cr.json()) as { id: string }
          tempChannels.set(ch.id, new Set([vs.userId]))
          await rest(botId, `/guilds/${vs.guildId}/members/${vs.userId}`, { method: 'PATCH', body: { channel_id: ch.id }, reason: 'tempvoc' })
        }
      } catch {
        /* ignore */
      }
      return
    }
    if (vs.channelId && tempChannels.has(vs.channelId)) (tempChannels.get(vs.channelId) as Set<string>).add(vs.userId)

    if (!cfg.voiceLogChannelId) return
    let text: string
    if (!prev && vs.channelId) text = `🔊 <@${vs.userId}> a rejoint <#${vs.channelId}>`
    else if (prev && !vs.channelId) text = `🔇 <@${vs.userId}> a quitté <#${prev}>`
    else text = `↔️ <@${vs.userId}> est passé de <#${prev}> à <#${vs.channelId}>`
    const touched = vs.channelId ?? prev
    if (touched && cfg.noLogChannelIds.includes(touched)) return
    await postEmbed(botId, cfg.voiceLogChannelId, 'Vocal', text, 0x38bdf8)
  }

  const handleMemberUpdate = async (botId: string, mu: BotMemberUpdate): Promise<void> => {
    const cfg = cfgOf(botId, mu.guildId)
    const key = `${botId}:${mu.guildId}:${mu.userId}`
    const prev = memberPrev.get(key)
    const nowRoles = new Set(mu.roles)
    const nowPremium = !!mu.premiumSince
    memberPrev.set(key, { roles: nowRoles, premium: nowPremium })
    if (!cfg.enabled || !prev) return // first sighting only seeds the baseline

    if (cfg.roleLogChannelId) {
      const added = mu.roles.filter((r) => !prev.roles.has(r))
      const removed = [...prev.roles].filter((r) => !nowRoles.has(r))
      const roles = rolesByGuild.get(`${botId}:${mu.guildId}`)
      const nameOf = (id: string): string => roles?.get(id)?.name ?? id
      if (added.length) await postEmbed(botId, cfg.roleLogChannelId, '🎭 Rôle ajouté', `<@${mu.userId}> a reçu : ${added.map((r) => `\`${nameOf(r)}\``).join(', ')}`, 0x22c55e)
      if (removed.length) await postEmbed(botId, cfg.roleLogChannelId, '🎭 Rôle retiré', `<@${mu.userId}> a perdu : ${removed.map((r) => `\`${nameOf(r)}\``).join(', ')}`, 0xf43f5e)
    }

    if (nowPremium !== prev.premium) {
      const gn = guildNameOf(botId, mu.guildId) ?? 'le serveur'
      if (nowPremium && cfg.boostLogChannelId) await postEmbed(botId, cfg.boostLogChannelId, '💜 Nouveau boost', `<@${mu.userId}> vient de booster ${gn} !`, 0xec4899)
      if (!nowPremium && cfg.boostLogChannelId) await postEmbed(botId, cfg.boostLogChannelId, '💔 Boost perdu', `<@${mu.userId}> ne booste plus ${gn}.`, 0x94a3b8)
      if (nowPremium && cfg.boostEmbed && cfg.boostLogChannelId) {
        const txt = cfg.boostEmbedText.replace(/\{user\}/g, `<@${mu.userId}>`).replace(/\{guild\}/g, gn)
        await postEmbed(botId, cfg.boostLogChannelId, '🎉 Merci du boost', txt, 0xec4899)
      }
    }
  }

  // ---- community & tools ----------------------------------------------------
  const snipeByChannel = new Map<string, { authorName: string; content: string; at: number }>()
  // tempvoc occupancy: temp channel id -> set of user ids currently inside
  const tempChannels = new Map<string, Set<string>>()
  // presence rotation timers, per bot
  const presenceTimers = new Map<string, ReturnType<typeof setInterval>>()

  const controlOf = (botId: string): BotControl => {
    const b = botOf(botId)
    if (!b.control) b.control = DEFAULT_CONTROL()
    return b.control
  }

  const applyControl = (botId: string): void => {
    const c = controlOf(botId)
    const phrases = c.activityText.split(',,').map((p) => p.trim()).filter(Boolean)
    const prev = presenceTimers.get(botId)
    if (prev) {
      clearInterval(prev)
      presenceTimers.delete(botId)
    }
    const push = (text: string): void => {
      botHub.setPresence(botId, 'servermod', { status: c.status, activityType: c.activityType, activityText: text, activityUrl: c.activityUrl })
    }
    if (phrases.length <= 1) {
      push(phrases[0] ?? '')
    } else {
      let i = 0
      push(phrases[0])
      presenceTimers.set(
        botId,
        setInterval(() => {
          i = (i + 1) % phrases.length
          push(phrases[i])
        }, 15_000)
      )
    }
  }

  // Download an avatar/icon URL into a data URI for PATCH /users/@me.
  const fetchDataUri = async (url: string): Promise<string | null> => {
    try {
      const r = await fetch(url)
      if (!r.ok) return null
      const type = r.headers.get('content-type') || 'image/png'
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length > 10 * 1024 * 1024) return null
      return `data:${type};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  }

  // Page through every member of a guild (needs GUILD_MEMBERS).
  type RawMember = { user: { id: string; bot?: boolean; username?: string }; roles: string[]; premium_since?: string | null }
  const allMembers = async (botId: string, guildId: string): Promise<RawMember[]> => {
    const out: RawMember[] = []
    let after = '0'
    for (let i = 0; i < 40; i++) {
      const r = await rest(botId, `/guilds/${guildId}/members?limit=1000&after=${after}`)
      if (!r || !r.ok) break
      const page = (await r.json()) as RawMember[]
      if (!page.length) break
      out.push(...page)
      after = page[page.length - 1].user.id
      if (page.length < 1000) break
    }
    return out
  }
  const roleHasAdmin = (botId: string, guildId: string, roleIds: string[]): boolean => {
    const roles = rolesByGuild.get(`${botId}:${guildId}`)
    if (!roles) return false
    return roleIds.some((rid) => {
      const rm = roles.get(rid)
      return rm && (rm.perms & PERM_ADMIN) === PERM_ADMIN
    })
  }

  const dmUser = async (botId: string, userId: string, content: string): Promise<boolean> => {
    try {
      const r = await rest(botId, '/users/@me/channels', { method: 'POST', body: { recipient_id: userId } })
      if (!r || !r.ok) return false
      const ch = (await r.json()) as { id: string }
      const s = await rest(botId, `/channels/${ch.id}/messages`, { method: 'POST', body: { content: content.slice(0, 1900) } })
      return !!(s && s.ok)
    } catch {
      return false
    }
  }

  // Blacklist: ban the member everywhere the bot is, now and on join.
  const enforceBlacklistJoin = async (botId: string, guildId: string, userId: string): Promise<boolean> => {
    const bl = botOf(botId).blacklist ?? []
    if (!bl.some((e) => e.id === userId)) return false
    await settle(botId, `/guilds/${guildId}/bans/${userId}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: 'blacklist du bot' })
    return true
  }

  // ---- reliable sends ----
  /** A send or a read is done only once Discord said so. Returns the wait before
   *  the next try (kept on `d`), or null when there is no point in trying again. */
  const MAX_REFUSALS = 5
  const retryIn = (d: SvmDelivery, status: number, waitMs: number): number | null => {
    if (status === 404) return null
    let delay: number
    if (status >= 400 && status < 500 && status !== 401 && status !== 429) {
      // refused: 15 min, 1 h, 4 h, 12 h, then given up
      d.refused = (d.refused ?? 0) + 1
      if (d.refused >= MAX_REFUSALS) return null
      delay = Math.min(900_000 * 4 ** (d.refused - 1), 43_200_000)
    } else {
      // rate limit, server or network trouble, no token: 1 min, doubling up to 1 h
      d.tries = (d.tries ?? 0) + 1
      delay = Math.max(waitMs, Math.min(60_000 * 2 ** (d.tries - 1), 3_600_000))
    }
    d.retryAt = Date.now() + delay
    return delay
  }
  const settled = (d: SvmDelivery): void => {
    delete d.tries
    delete d.refused
    delete d.retryAt
  }
  const retryAfter = (r: Response): number => Number(r.headers.get('retry-after')) * 1000 || 0
  /** status 0: nothing came back (network or token). */
  const send = async (botId: string, path: string, method: string, body: unknown): Promise<{ ok: boolean; status: number; waitMs: number }> => {
    try {
      const r = await rest(botId, path, { method, body })
      return r ? { ok: r.ok, status: r.status, waitMs: retryAfter(r) } : { ok: false, status: 0, waitMs: 0 }
    } catch {
      return { ok: false, status: 0, waitMs: 0 }
    }
  }
  /** Same nonce for every try of one message, so Discord does not post it twice. */
  const once = (key: string): { nonce: string; enforce_nonce: true } => ({ nonce: createHash('sha1').update(key).digest('hex').slice(0, 25), enforce_nonce: true })

  // ---- reminders ----
  const reminderTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const sendingReminders = new Set<string>()
  const hasReminder = (botId: string, rem: SvmReminder): boolean => !!store.bots[botId]?.reminders?.includes(rem)
  const fireReminder = async (botId: string, rem: SvmReminder): Promise<void> => {
    // gone, switched off, or already on its way: nothing to send
    if (!botLive(botId) || !hasReminder(botId, rem) || sendingReminders.has(rem.id)) return
    sendingReminders.add(rem.id)
    const res = await send(botId, `/channels/${rem.channelId}/messages`, 'POST', {
      content: `⏰ ${rem.text}`.slice(0, 1900),
      ...once(`r:${rem.id}:${rem.at}`)
    })
    sendingReminders.delete(rem.id)
    if (!hasReminder(botId, rem)) return
    const b = botOf(botId)
    const delay = res.ok ? 0 : retryIn(rem, res.status, res.waitMs)
    if (delay === null) log('warn', `rappel abandonné (HTTP ${res.status}) : ${rem.text.slice(0, 60)}`)
    if (res.ok && rem.repeatMs) {
      settled(rem)
      rem.at = Date.now() + rem.repeatMs
    } else if (res.ok || delay === null) b.reminders = (b.reminders ?? []).filter((r) => r.id !== rem.id)
    else log('warn', `rappel non envoyé (${res.status || 'réseau ou token'}), nouvel essai dans ${Math.ceil(delay / 60_000)} min`)
    persist()
    // no timer left in the map: stopped or switched off meanwhile
    if (hasReminder(botId, rem) && reminderTimers.has(rem.id)) scheduleReminder(botId, rem)
  }
  function scheduleReminder(botId: string, rem: SvmReminder): void {
    const existing = reminderTimers.get(rem.id)
    if (existing) clearTimeout(existing)
    const delay = Math.max(0, Math.max(rem.at, rem.retryAt ?? 0) - Date.now())
    // setTimeout caps around 24.8 days; re-arm beyond that.
    if (delay > 2_000_000_000) {
      reminderTimers.set(rem.id, setTimeout(() => scheduleReminder(botId, rem), 2_000_000_000))
      return
    }
    reminderTimers.set(rem.id, setTimeout(() => void fireReminder(botId, rem), delay))
  }

  // ---- giveaways ----
  const GIVEAWAY_EMOJI = '🎉'
  const giveawayTimers = new Map<string, ReturnType<typeof setTimeout>>()
  // Everyone who reacted with the giveaway emoji, minus bots. Every page must be
  // read: a partial or failed read throws, it never means "nobody took part".
  // A short rate limit is waited out on the same page.
  const PAGE_WAITS = 5
  const giveawayEntrants = async (botId: string, g: SvmGiveaway): Promise<string[]> => {
    const path = `/channels/${g.channelId}/messages/${g.id}/reactions/${encodeURIComponent(GIVEAWAY_EMOJI)}?limit=100`
    const ids: string[] = []
    let after = ''
    let waits = 0
    for (;;) {
      const r = await rest(botId, after ? `${path}&after=${after}` : path)
      if (!r) throw new EntrantsError('token indisponible')
      if (r.status === 429 && waits < PAGE_WAITS && retryAfter(r) <= 60_000) {
        waits += 1
        await new Promise((done) => setTimeout(done, retryAfter(r) || 1000))
        if (!botLive(botId) || !store.bots[botId]?.giveaways?.includes(g)) throw new EntrantsError('interrompu')
        continue
      }
      if (!r.ok) throw new EntrantsError(`HTTP ${r.status}`, r.status, retryAfter(r))
      const users = (await r.json()) as { id: string; bot?: boolean }[]
      for (const u of users) if (!u.bot) ids.push(u.id)
      if (users.length < 100) return ids
      after = users[users.length - 1].id
      waits = 0
    }
  }
  const pickWinners = (ids: string[], n: number): string[] => {
    const pool = [...ids]
    const out: string[] = []
    while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
    return out
  }
  const endingGiveaways = new Set<string>()
  type Ending = 'drawn' | 'closed' | 'retry' | 'unsaved' | 'busy' | 'off'
  const hasGiveaway = (botId: string, g: SvmGiveaway): boolean => !!store.bots[botId]?.giveaways?.includes(g)
  const endGiveaway = async (botId: string, g: SvmGiveaway): Promise<Ending> => {
    if (g.ended || !botLive(botId) || !hasGiveaway(botId, g)) return 'off'
    if (endingGiveaways.has(g.id)) return 'busy'
    endingGiveaways.add(g.id)
    try {
      let entrants: string[] = []
      let dropped = ''
      try {
        entrants = await giveawayEntrants(botId, g)
      } catch (e) {
        // removed or switched off meanwhile: nothing to retry
        if (!botLive(botId) || !hasGiveaway(botId, g)) return 'off'
        const status = e instanceof EntrantsError ? e.status : 0
        const delay = retryIn(g, status, e instanceof EntrantsError ? e.waitMs : 0)
        if (delay === null) dropped = status === 404 ? 'message ou salon supprimé' : `accès refusé (HTTP ${status})`
        else {
          persist()
          log('warn', `giveaway ${g.prize} : participants illisibles (${(e as Error).message}), nouvel essai dans ${Math.ceil(delay / 60_000)} min`)
          scheduleGiveaway(botId, g)
          return 'retry'
        }
      }
      // switched off or removed while reading: left as is for later
      if (!botLive(botId) || !hasGiveaway(botId, g)) return 'off'
      const before = { tries: g.tries, refused: g.refused, retryAt: g.retryAt }
      settled(g)
      g.ended = true
      g.wonBy = dropped ? [] : pickWinners(entrants, Math.max(1, g.winners))
      if (!dropped) g.announce = {}
      // a draw that is not saved would be drawn again after a restart
      if (!persist()) {
        Object.assign(g, before, { ended: false })
        delete g.wonBy
        delete g.announce
        retryIn(g, 0, 0)
        log('warn', `giveaway ${g.prize} : enregistrement impossible, tirage reporté`)
        scheduleGiveaway(botId, g)
        return 'unsaved'
      }
      clearTimeout(giveawayTimers.get(g.id))
      giveawayTimers.delete(g.id)
      if (dropped) {
        log('warn', `giveaway ${g.prize} : ${dropped}, clos sans tirage`)
        return 'closed'
      }
      await announceGiveaway(botId, g)
      return 'drawn'
    } finally {
      endingGiveaways.delete(g.id)
    }
  }
  /** Posts the saved winners, then marks the first message; kept until both worked. */
  const announcing = new Set<string>()
  const announceGiveaway = async (botId: string, g: SvmGiveaway): Promise<void> => {
    const state = g.announce
    if (!state || !botLive(botId) || !hasGiveaway(botId, g) || announcing.has(g.id)) return
    announcing.add(g.id)
    try {
      const won = g.wonBy ?? []
      const names = won.map((id) => `<@${id}>`).join(', ')
      let res = { ok: true, status: 200, waitMs: 0 }
      if (!state.posted) {
        const content = g.round
          ? won.length
            ? `🎉 Nouveau tirage pour **${g.prize}** : ${names}`
            : 'Aucune participation à rejouer.'
          : won.length
            ? `🎉 **Giveaway terminé !**\nLot : **${g.prize}**\nGagnant(s) : ${names}`
            : `🎉 **Giveaway terminé !**\nLot : **${g.prize}**\nAucune participation, pas de gagnant.`
        res = await send(botId, `/channels/${g.channelId}/messages`, 'POST', {
          content,
          allowed_mentions: { users: won },
          ...once(`g:${g.id}:${g.round ?? 0}`)
        })
        if (res.ok) {
          settled(state)
          state.posted = true
          persist()
        }
      }
      if (res.ok && !g.round) {
        res = await send(botId, `/channels/${g.channelId}/messages/${g.id}`, 'PATCH', {
          content: `🎉 **GIVEAWAY TERMINÉ** · ${g.prize}\n${won.length ? `Gagnant(s) : ${names}` : 'Aucun gagnant.'}`
        })
      }
      if (g.announce !== state || !hasGiveaway(botId, g)) return
      const delay = res.ok ? null : retryIn(state, res.status, res.waitMs)
      if (delay === null) {
        if (!res.ok)
          log('warn', `giveaway ${g.prize} : ${state.posted ? 'annonce publiée, message d’origine laissé tel quel' : 'annonce abandonnée'} (HTTP ${res.status})`)
        delete g.announce
        clearTimeout(giveawayTimers.get(g.id))
        giveawayTimers.delete(g.id)
      } else
        log('warn', `giveaway ${g.prize} : ${state.posted ? 'annonce publiée, message d’origine non modifié' : 'annonce non envoyée'} (${res.status || 'réseau ou token'}), nouvel essai dans ${Math.ceil(delay / 60_000)} min`)
      persist()
      if (delay !== null && botLive(botId)) scheduleGiveaway(botId, g)
    } finally {
      announcing.delete(g.id)
    }
  }
  const scheduleGiveaway = (botId: string, g: SvmGiveaway): void => {
    if (g.ended && !g.announce) return
    const existing = giveawayTimers.get(g.id)
    if (existing) clearTimeout(existing)
    const due = g.announce ? (g.announce.retryAt ?? 0) : Math.max(g.at, g.retryAt ?? 0)
    const delay = Math.max(0, due - Date.now())
    if (delay > 2_000_000_000) {
      giveawayTimers.set(g.id, setTimeout(() => scheduleGiveaway(botId, g), 2_000_000_000))
      return
    }
    giveawayTimers.set(g.id, setTimeout(() => void (g.ended ? announceGiveaway(botId, g) : endGiveaway(botId, g)), delay))
  }

  // ---- component interactions (role menus, suggestion votes) ----
  const ackInteraction = async (i: BotInteraction, type: number, data?: unknown): Promise<void> => {
    try {
      await fetch(`${DISCORD_API}/interactions/${i.id}/${i.token}/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data !== undefined ? { type, data } : { type })
      })
    } catch {
      /* ignore */
    }
  }

  // ---- tickets --------------------------------------------------------------
  const TICKET_ALLOW = (VIEW_CHANNEL | SEND_MESSAGES | READ_HISTORY).toString()
  const ticketCfgOf = (botId: string, guildId: string): TicketConfig => {
    const b = botOf(botId)
    b.tickets = b.tickets ?? {}
    b.tickets[guildId] = b.tickets[guildId] ?? { categoryId: null, supportRoleIds: [], logChannelId: null, counter: 0 }
    return b.tickets[guildId]
  }
  const createTicket = async (botId: string, guildId: string, openerId: string, openerName: string): Promise<string | null> => {
    const tc = ticketCfgOf(botId, guildId)
    const overwrites = [
      { id: guildId, type: 0, deny: VIEW_CHANNEL.toString() },
      { id: openerId, type: 1, allow: TICKET_ALLOW },
      ...tc.supportRoleIds.map((r) => ({ id: r, type: 0, allow: TICKET_ALLOW }))
    ]
    const safe = (openerName || 'membre').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'membre'
    const body: Record<string, unknown> = { name: `ticket-${safe}`, type: 0, permission_overwrites: overwrites }
    if (tc.categoryId) body.parent_id = tc.categoryId
    const cr = await rest(botId, `/guilds/${guildId}/channels`, { method: 'POST', body, reason: `ticket de ${openerName}` })
    if (!cr || !cr.ok) return null
    const ch = (await cr.json()) as { id: string }
    tc.counter += 1
    const b = botOf(botId)
    b.openTickets = b.openTickets ?? {}
    b.openTickets[ch.id] = { guildId, openerId, claimedBy: null }
    persist()
    await rest(botId, `/channels/${ch.id}/messages`, {
      method: 'POST',
      body: {
        content: `<@${openerId}>`,
        embeds: [{ title: '🎫 Ticket ouvert', description: 'Un membre du staff va te répondre. Décris ta demande en détail.', color: 0x8b5cf6 }],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, label: 'Prendre en charge', custom_id: 'svmticket:claim' },
              { type: 2, style: 4, label: 'Fermer', custom_id: 'svmticket:close' }
            ]
          }
        ],
        allowed_mentions: { parse: ['users'] }
      }
    })
    return ch.id
  }
  const closeTicket = async (botId: string, channelId: string, byLabel: string, reason: string | null): Promise<boolean> => {
    const b = botOf(botId)
    const rec = b.openTickets?.[channelId]
    if (!rec) return false
    const tc = b.tickets?.[rec.guildId]
    if (tc?.logChannelId) {
      await postEmbed(botId, tc.logChannelId, '🔒 Ticket fermé', `**Ouvert par :** <@${rec.openerId}>\n**Fermé par :** ${byLabel}${reason ? `\n**Raison :** ${reason}` : ''}`, 0xf43f5e)
    }
    delete b.openTickets![channelId]
    persist()
    await reply(botId, channelId, '🔒 Fermeture du ticket dans 5 secondes…')
    setTimeout(() => void rest(botId, `/channels/${channelId}`, { method: 'DELETE', reason: 'ticket fermé' }).catch(() => {}), 5000)
    return true
  }

  // ---- modmail --------------------------------------------------------------
  const chanSafe = (name: string): string => (name || 'membre').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'membre'
  const findModmailChannel = (botId: string, guildId: string, userId: string): string | null => {
    const open = botOf(botId).openModmail ?? {}
    return Object.keys(open).find((cid) => open[cid].guildId === guildId && open[cid].userId === userId) ?? null
  }
  const openModmailChannel = async (botId: string, guildId: string, userId: string, userName: string): Promise<string | null> => {
    const b = botOf(botId)
    const conf = b.modmail?.[guildId]
    const cfg = cfgOf(botId, guildId)
    const overwrites = [{ id: guildId, type: 0, deny: VIEW_CHANNEL.toString() }, ...cfg.modRoleIds.map((r) => ({ id: r, type: 0, allow: TICKET_ALLOW }))]
    const body: Record<string, unknown> = { name: `modmail-${chanSafe(userName)}`, type: 0, permission_overwrites: overwrites }
    if (conf?.categoryId) body.parent_id = conf.categoryId
    const cr = await rest(botId, `/guilds/${guildId}/channels`, { method: 'POST', body, reason: 'modmail' })
    if (!cr || !cr.ok) return null
    const ch = (await cr.json()) as { id: string }
    b.openModmail = b.openModmail ?? {}
    b.openModmail[ch.id] = { guildId, userId }
    persist()
    await postEmbed(botId, ch.id, '📬 Modmail ouvert', `Conversation avec <@${userId}> (\`${userId}\`).\nÉcris ici (hors commandes) pour lui répondre en privé. \`close\` pour fermer.`, cfg.embedColor)
    return ch.id
  }
  // Routes an incoming DM to the matching guild's modmail channel.
  const handleDm = async (botId: string, m: BotMessage): Promise<void> => {
    const b = botOf(botId)
    if (!b.modmail || !Object.keys(b.modmail).length) return
    let target: string | null = null
    for (const g of guildsByBot.get(botId) ?? []) {
      if (!b.modmail[g.id]) continue
      const mr = await rest(botId, `/guilds/${g.id}/members/${m.authorId}`)
      if (mr && mr.ok) {
        target = g.id
        break
      }
    }
    if (!target || !cfgOf(botId, target).enabled) return
    let channelId = findModmailChannel(botId, target, m.authorId)
    if (!channelId) channelId = await openModmailChannel(botId, target, m.authorId, m.authorName)
    if (!channelId) return
    await postEmbed(botId, channelId, `📩 ${m.authorName}`, m.content.slice(0, 1800) || '*(pièce jointe)*', cfgOf(botId, target).embedColor)
  }

  const handleInteraction = async (botId: string, i: BotInteraction): Promise<void> => {
    if (!i.guildId) return
    if (i.customId === 'svmticket:open') {
      const id = await createTicket(botId, i.guildId, i.userId, i.username)
      await ackInteraction(i, 4, { flags: 64, content: id ? `✅ Ton ticket : <#${id}>` : '❌ Impossible de créer le ticket (vérifie les permissions du bot).' })
      return
    }
    if (i.customId === 'svmticket:claim' && i.channelId) {
      const rec = botOf(botId).openTickets?.[i.channelId]
      if (!rec) return void (await ackInteraction(i, 4, { flags: 64, content: 'Ce salon n’est pas un ticket.' }))
      rec.claimedBy = i.userId
      persist()
      await ackInteraction(i, 4, { content: `🙋 Ticket pris en charge par <@${i.userId}>.` })
      return
    }
    if (i.customId === 'svmticket:close' && i.channelId) {
      await ackInteraction(i, 6)
      await closeTicket(botId, i.channelId, `<@${i.userId}>`, null)
      return
    }
    // formulaire: button opens a modal with the questions.
    if (i.customId.startsWith('svmform:')) {
      const form = botOf(botId).forms?.[i.customId.slice('svmform:'.length)]
      if (!form) return void (await ackInteraction(i, 4, { flags: 64, content: 'Ce formulaire n’existe plus.' }))
      await ackInteraction(i, 9, {
        custom_id: `svmformsub:${form.id}`,
        title: form.title.slice(0, 45),
        components: form.questions.slice(0, 5).map((q, idx) => ({
          type: 1,
          components: [{ type: 4, custom_id: `q${idx}`, label: q.slice(0, 45), style: 2, required: true, max_length: 1000 }]
        }))
      })
      return
    }
    // formulaire: modal submit posts the answers to the form's log channel.
    if (i.isModalSubmit && i.customId.startsWith('svmformsub:')) {
      const form = botOf(botId).forms?.[i.customId.slice('svmformsub:'.length)]
      if (!form) return void (await ackInteraction(i, 4, { flags: 64, content: 'Ce formulaire n’existe plus.' }))
      const answers = form.questions.slice(0, 5).map((q, idx) => `**${q}**\n${i.fields?.[`q${idx}`] || '*(vide)*'}`).join('\n\n')
      await postEmbed(botId, form.logChannelId, `📋 ${form.title}`, `**Par :** <@${i.userId}>\n\n${answers}`, cfgOf(botId, i.guildId).embedColor)
      await ackInteraction(i, 4, { flags: 64, content: '✅ Merci, ta réponse a été envoyée.' })
      return
    }
    if (i.customId.startsWith('svmrole:')) {
      await ackInteraction(i, 6) // deferred update, no visible change
      const roleId = i.customId.slice('svmrole:'.length)
      const mr = await rest(botId, `/guilds/${i.guildId}/members/${i.userId}`)
      if (!mr || !mr.ok) return
      const mem = (await mr.json()) as { roles: string[] }
      const has = mem.roles.includes(roleId)
      await rest(botId, `/guilds/${i.guildId}/members/${i.userId}/roles/${roleId}`, { method: has ? 'DELETE' : 'PUT', reason: 'rolemenu' })
      return
    }
    if ((i.customId === 'svmsug:up' || i.customId === 'svmsug:down') && i.messageId) {
      const b = botOf(botId)
      const rec = b.suggestions?.[i.messageId]
      if (!rec) return void (await ackInteraction(i, 6))
      const up = new Set(rec.up)
      const down = new Set(rec.down)
      if (i.customId === 'svmsug:up') {
        down.delete(i.userId)
        if (up.has(i.userId)) up.delete(i.userId)
        else up.add(i.userId)
      } else {
        up.delete(i.userId)
        if (down.has(i.userId)) down.delete(i.userId)
        else down.add(i.userId)
      }
      rec.up = [...up]
      rec.down = [...down]
      persist()
      // UPDATE_MESSAGE with refreshed button counts.
      await ackInteraction(i, 7, {
        components: [{ type: 1, components: [{ type: 2, style: 3, label: `👍 ${rec.up.length}`, custom_id: 'svmsug:up' }, { type: 2, style: 4, label: `👎 ${rec.down.length}`, custom_id: 'svmsug:down' }] }]
      })
      return
    }
  }

  // ---- command handling -----------------------------------------------------
  const HELP = [
    '**Modération** · préfixe configurable',
    '`clear <n> [membre]` · `clear all sanctions` · `warn <membre> [raison]`',
    '`mute/tempmute/unmute <membre> [durée] [raison]`',
    '`kick/ban/tempban/unban <membre> [durée] [raison]` · `banlist` · `unbanall`',
    '`addrole/delrole <membre> <rôle>` · `derank <membre>` · `temprole <membre> <rôle> <durée>`',
    '`lock/unlock [salon]` · `lockall/unlockall` · `slowmode <durée> [salon]`',
    '`sanctions <membre>` · `del sanction <membre> <n>` · `clear sanction <membre>`',
    '**Réglages** `settings` · `prefix <p>` · `say <msg>` · `timeout on/off` · `clear limit <n>` · `set muterole <rôle>`',
    '**Automod** `antispam on/off | <n>/<sec>` · `antilink on/off | invite/all` · `antimassmention on/off | <n>` · `antibadword on/off` · `badword add/del/list` · `clear badwords` · `spam/link allow/deny/reset [salon]`',
    '**Strikes** `strike [<spam/link/mention/badword> <n>]` · `punish` · `add punish <strikes> <mute/kick/ban> [durée]` · `del punish <n>` · `punish setup`',
    '**Antiraid** `secur [off/on/max]` · `antitoken on/off/lock | <n>/<durée>` · `creation limit <durée>` · `antiupdate/antichannel/antirole/antiwebhook/antiunban/antibot off/on/max` · `antiban/antieveryone/antideco off/on/max | <n>/<durée>` · `antirole danger/all`',
    '**Antiraid** `blrank on/off/max | danger/all | add/del <membre>` · `punition <protection/all> <derank/kick/ban>` · `wl <membre>` · `unwl <membre>` · `clear wl` · `clear webhooks` · `raidlog on/off [salon]` · `raidping <rôles>`',
    '**Logs** `modlog/messagelog/voicelog/rolelog/boostlog on/off [salon]` · `messagelog verbose on/off` · `nolog add/del [salon]` · `autoconfiglog` · `boost embed on/off/test` · `set boostembed <texte>`',
    '**Outils** `serverinfo` · `user/member [membre]` · `role <rôle>` · `channel [salon]` · `pic/banner [membre]` · `server pic/banner` · `snipe` · `emoji <émoji>` · `boosters` · `alladmins` · `allbots` · `botadmins` · `rolemembers <rôle>`',
    '**Mod+** `cmute/tempcmute/uncmute <membre>` · `mutelist` · `unmuteall` · `noderank add/del <rôle>` · `massiverole/unmassiverole <rôle> [rôle]` · `piconly add/del [salon]` · `public on/off | allow/deny/reset [salon]` · `autopublish on/off` · `autodelete moderation command <on/off/durée>` · `perms` · `set perm <cmd> <rôle>` · `del perm <rôle>` · `clear perms`',
    '**Bot** `set name/pic/profil` · `theme <hex>` · `stream/playto/watch/listen/compet [texte]` · `remove activity` · `online/idle/dnd/invisible` · `server list` · `invite <id>` · `serverleave <id>` · `mp <membre> <msg>` · `mainprefix <p>` · `bl/unbl/blinfo/bl list/clear bl`',
    '**Communauté** `rolemenu <rôles>` · `suggestion settings` · `suggestion <msg>` · `leaderboard suggestion` · `reminder <durée> <msg>` · `reminder list` · `tempvoc <id salon>/off` · `custom <mot> <réponse>` · `custom del <mot>` · `custom transfer <id>` · `customlist` · `clear custom` · `emoji backup <nom>` · `backup list` · `load/delete emoji backup <nom>`',
    '**Divers** `calc <calcul>` · `choose <a, b, c>` · `wiki <mot>` · `wiki search <mot>` · `loading <durée> <msg>` · `sync <salon/catégorie/all>` · `renew [salon]`',
    '**Giveaways** `giveaway <durée> [nb] <lot>` · `end giveaway <id>` · `reroll [id]`',
    '**Vocal** `voicemove <départ> <arrivée>` · `voicekick <membre...>` · `cleanup [salon]` · `bringall <salon>`',
    '**Serveur** `restrict <émoji> <rôle>` · `unrestrict <émoji>` · `autoreact add/del <salon> <émoji>` · `autoreact list` · `create <émoji> [nom]` · `newsticker [nom]` · `add/del button <lien>` (en réponse à un message du bot)',
    '**Arrivées/Départs** `join settings` · `join message/channel/dm <…/off>` · `join role add/del <rôle>` · `join test` · `leave settings` · `leave message/channel <…/off>` · `leave test`',
    '**Tickets** `ticket panel [salon]` · `ticket category <catégorie/off>` · `ticket role add/del <rôle>` · `ticket log <salon/off>` · (dans un ticket) `claim` · `rename <nom>` · `add/del <membre>` · `close [raison]`',
    '**Formulaires** `formulaire list` · `formulaire create <#salon-log> | Titre | Q1 | Q2 …` · `formulaire panel <id> [salon]` · `formulaire del <id>`',
    '**Modmail** `modmail on/off` · `modmail category <catégorie>` · `openmodmail <membre>` · (dans un modmail) écris pour répondre en DM · `close`',
    '**Backups** `server backup <nom>` · `backup list server` · `load server backup <nom>` (recrée ce qui manque, ne supprime rien) · `delete server backup <nom>`'
  ].join('\n')

  const handleMessage = async (botId: string, m: BotMessage): Promise<void> => {
    if (m.authorBot) return
    if (!m.guildId) {
      await handleDm(botId, m)
      return
    }
    const guildId = m.guildId
    const cfg = cfgOf(botId, guildId)
    if (!cfg.enabled) return
    // modmail: a non-command message in a modmail channel is relayed to the user's DM.
    const mm = botOf(botId).openModmail?.[m.channelId]
    if (mm && mm.guildId === guildId && !m.content.startsWith(cfg.prefix)) {
      if (m.content.trim()) await sendDm(botId, mm.userId, m.content.slice(0, 1900))
      return
    }
    cacheMsg(m) // snapshot for delete/edit logging and snipe
    // server autoreact: add the configured reactions to every new message here.
    const arEmojis = cfg.autoreacts?.[m.channelId]
    if (arEmojis && arEmojis.length) {
      for (const e of arEmojis) {
        await rest(botId, `/channels/${m.channelId}/messages/${m.id}/reactions/${encodeURIComponent(e)}/@me`, { method: 'PUT' }).catch(() => {})
      }
    }
    // autopublish: crosspost messages posted in announcement channels (type 5), with a lazily-cached channel type.
    if (cfg.autopublish) {
      const ck = `${botId}:${m.channelId}`
      let isAnnounce = announceCache.get(ck)
      if (isAnnounce === undefined) {
        const cr = await rest(botId, `/channels/${m.channelId}`)
        isAnnounce = cr && cr.ok ? ((await cr.json()) as { type?: number }).type === 5 : false
        announceCache.set(ck, isAnnounce)
      }
      if (isAnnounce) await rest(botId, `/channels/${m.channelId}/messages/${m.id}/crosspost`, { method: 'POST' }).catch(() => {})
    }
    await runAutomod(botId, guildId, guildsByBot.get(botId)?.find((g) => g.id === guildId)?.name ?? null, cfg, m)
    // antiraid: rate-limited @everyone / @here abuse.
    if (cfg.raid.antieveryone !== 'off' && m.mentionEveryone) {
      await ensureGuildMeta(botId, guildId)
      const lvl = cfg.raid.antieveryone
      const exempt = lvl !== 'max' && (canModerate(botId, guildId, m) || cfg.whitelistIds.includes(m.authorId) || m.memberRoleIds.some((r) => cfg.whitelistIds.includes(r)))
      if (!exempt && bumpRate(`${botId}:${guildId}:antieveryone:${m.authorId}`, cfg.antieveryoneWindow * 1000, cfg.antieveryoneCount)) {
        const gn = guildNameOf(botId, guildId)
        await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE', reason: 'antieveryone' })
        await raidPunishMember(botId, guildId, gn, m.authorId, cfg.raidPunish.antieveryone)
        await raidLog(botId, guildId, gn, cfg, `antieveryone déclenché par <@${m.authorId}> (punition ${cfg.raidPunish.antieveryone})`)
      }
    }
    // piconly: selfie channels accept only images/attachments.
    if (cfg.picOnlyChannelIds.includes(m.channelId) && m.attachments === 0 && !/(https?:\/\/\S+\.(png|jpe?g|gif|webp))/i.test(m.content)) {
      await ensureGuildMeta(botId, guildId)
      if (!canModerate(botId, guildId, m)) {
        await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE', reason: 'piconly' })
        return
      }
    }
    if (!m.content.startsWith(cfg.prefix)) return
    const body = m.content.slice(cfg.prefix.length).trim()
    if (!body) return
    const tokens = body.split(/\s+/)
    let cmd = tokens[0].toLowerCase()
    let rest0 = tokens.slice(1)
    // two-word commands
    if (cmd === 'del' && rest0[0]?.toLowerCase() === 'sanction') {
      cmd = 'delsanction'
      rest0 = rest0.slice(1)
    } else if (cmd === 'del' && rest0[0]?.toLowerCase() === 'punish') {
      cmd = 'delpunish'
      rest0 = rest0.slice(1)
    } else if (cmd === 'add' && rest0[0]?.toLowerCase() === 'punish') {
      cmd = 'addpunish'
      rest0 = rest0.slice(1)
    } else if (cmd === 'set' && rest0[0]?.toLowerCase() === 'muterole') {
      cmd = 'setmuterole'
      rest0 = rest0.slice(1)
    } else if (cmd === 'punish' && rest0[0]?.toLowerCase() === 'setup') {
      cmd = 'punishsetup'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'all' && rest0[1]?.toLowerCase() === 'sanctions') {
      cmd = 'clearallsanctions'
      rest0 = rest0.slice(2)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'limit') {
      cmd = 'clearlimit'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'badwords') {
      cmd = 'clearbadwords'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'sanction') {
      cmd = 'clearsanction'
      rest0 = rest0.slice(1)
    } else if (cmd === 'creation' && rest0[0]?.toLowerCase() === 'limit') {
      cmd = 'creationlimit'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'webhooks') {
      cmd = 'clearwebhooks'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'wl') {
      cmd = 'clearwl'
      rest0 = rest0.slice(1)
    } else if (cmd === 'security') {
      cmd = 'secur'
    } else if (cmd === 'wiki' && rest0[0]?.toLowerCase() === 'search') {
      cmd = 'wikisearch'
      rest0 = rest0.slice(1)
    } else if (cmd === 'end' && rest0[0]?.toLowerCase() === 'giveaway') {
      cmd = 'endgiveaway'
      rest0 = rest0.slice(1)
    } else if (cmd === 'boost' && rest0[0]?.toLowerCase() === 'embed') {
      cmd = 'boostembed'
      rest0 = rest0.slice(1)
    } else if (cmd === 'set' && rest0[0]?.toLowerCase() === 'boostembed') {
      cmd = 'setboostembed'
      rest0 = rest0.slice(1)
    } else if (cmd === 'set' && ['name', 'pic', 'profil'].includes(rest0[0]?.toLowerCase())) {
      cmd = 'set' + rest0[0].toLowerCase()
      rest0 = rest0.slice(1)
    } else if (cmd === 'set' && rest0[0]?.toLowerCase() === 'perm') {
      cmd = 'setperm'
      rest0 = rest0.slice(1)
    } else if (cmd === 'del' && rest0[0]?.toLowerCase() === 'perm') {
      cmd = 'delperm'
      rest0 = rest0.slice(1)
    } else if (cmd === 'add' && rest0[0]?.toLowerCase() === 'button') {
      cmd = 'addbutton'
      rest0 = rest0.slice(1)
    } else if (cmd === 'del' && rest0[0]?.toLowerCase() === 'button') {
      cmd = 'delbutton'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'perms') {
      cmd = 'clearperms'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'bl') {
      cmd = 'clearbl'
      rest0 = rest0.slice(1)
    } else if (cmd === 'clear' && rest0[0]?.toLowerCase() === 'custom') {
      cmd = 'clearcustom'
      rest0 = rest0.slice(1)
    } else if (cmd === 'remove' && rest0[0]?.toLowerCase() === 'activity') {
      cmd = 'removeactivity'
      rest0 = rest0.slice(1)
    } else if (cmd === 'server' && rest0[0]?.toLowerCase() === 'backup') {
      cmd = 'serverbackup'
      rest0 = rest0.slice(1)
    } else if (cmd === 'delete' && rest0[0]?.toLowerCase() === 'server' && rest0[1]?.toLowerCase() === 'backup') {
      cmd = 'deleteserverbackup'
      rest0 = rest0.slice(2)
    } else if (cmd === 'load' && rest0[0]?.toLowerCase() === 'server' && rest0[1]?.toLowerCase() === 'backup') {
      cmd = 'loadserverbackup'
      rest0 = rest0.slice(2)
    } else if (cmd === 'server' && ['pic', 'banner', 'list'].includes(rest0[0]?.toLowerCase())) {
      cmd = 'server' + rest0[0].toLowerCase()
      rest0 = rest0.slice(1)
    } else if (cmd === 'bl' && rest0[0]?.toLowerCase() === 'list') {
      cmd = 'bllist'
      rest0 = rest0.slice(1)
    } else if (cmd === 'reminder' && rest0[0]?.toLowerCase() === 'list') {
      cmd = 'reminderlist'
      rest0 = rest0.slice(1)
    } else if (cmd === 'suggestion' && rest0[0]?.toLowerCase() === 'settings') {
      cmd = 'suggestionsettings'
      rest0 = rest0.slice(1)
    } else if (cmd === 'leaderboard' && rest0[0]?.toLowerCase() === 'suggestion') {
      cmd = 'leaderboardsuggestion'
      rest0 = rest0.slice(1)
    } else if (cmd === 'load' && rest0[0]?.toLowerCase() === 'emoji' && rest0[1]?.toLowerCase() === 'backup') {
      cmd = 'loademojibackup'
      rest0 = rest0.slice(2)
    } else if (cmd === 'delete' && rest0[0]?.toLowerCase() === 'emoji' && rest0[1]?.toLowerCase() === 'backup') {
      cmd = 'deleteemojibackup'
      rest0 = rest0.slice(2)
    } else if (cmd === 'emoji' && rest0[0]?.toLowerCase() === 'backup') {
      cmd = 'emojibackup'
      rest0 = rest0.slice(1)
    } else if (cmd === 'backup' && rest0[0]?.toLowerCase() === 'list') {
      cmd = 'backuplist'
      rest0 = rest0.slice(1)
    }

    const guildName = guildsByBot.get(botId)?.find((g) => g.id === guildId)?.name ?? null

    if (cmd === 'help') {
      // HELP is longer than one Discord message: send it in <1900-char chunks, splitting on line breaks.
      let chunk = ''
      for (const line of HELP.split('\n')) {
        if (chunk.length + line.length + 1 > 1900) {
          if (chunk) await reply(botId, m.channelId, chunk)
          chunk = ''
        }
        chunk += (chunk ? '\n' : '') + line
      }
      if (chunk) await reply(botId, m.channelId, chunk)
      return
    }

    // Custom commands are public keyword -> response, no permission needed.
    const customResp = botOf(botId).custom?.[guildId]?.[cmd]
    if (customResp) {
      await reply(botId, m.channelId, customResp.replace(/\{user\}/g, `<@${m.authorId}>`).replace(/\{server\}/g, guildName ?? ''))
      return
    }

    await ensureGuildMeta(botId, guildId)
    // Utility commands anyone may run when public commands are on.
    const PUBLIC_CMDS = new Set(['serverinfo', 'vocinfo', 'user', 'member', 'role', 'channel', 'pic', 'avatar', 'banner', 'serverpic', 'serverbanner', 'snipe', 'boosters', 'alladmins', 'allbots', 'botadmins', 'rolemembers', 'emoji', 'suggestion', 'customlist', 'calc', 'choose', 'wiki', 'wikisearch'])
    const mayUse = (): boolean => {
      if (canModerate(botId, guildId, m)) return true
      const cp = botOf(botId).cmdPerms?.[guildId]?.[cmd]
      if (cp && (cp.includes(m.authorId) || m.memberRoleIds.some((r) => cp.includes(r)))) return true
      const publicOn = cfg.publicOverrides?.[m.channelId] ?? cfg.publicCommands
      if (PUBLIC_CMDS.has(cmd) && publicOn) return true
      return false
    }
    if (!mayUse()) {
      await reply(botId, m.channelId, '⛔ Tu n’as pas la permission.')
      return
    }

    const argStr = rest0.join(' ')
    const modName = m.authorName
    const modId = m.authorId

    let recognized = true
    try {
      switch (cmd) {
        case 'clear': {
          const n = Math.min(Math.max(1, parseInt(rest0[0] || '0', 10) || 0), cfg.clearLimit, 100)
          if (!n) return void (await reply(botId, m.channelId, 'Usage : `clear <nombre> [membre]`'))
          const filterId = parseTargets(rest0.slice(1).join(' '))[0] ?? null
          const mr = await rest(botId, `/channels/${m.channelId}/messages?limit=${Math.min(n + 1, 100)}`)
          if (!mr || !mr.ok) return void (await reply(botId, m.channelId, '❌ Lecture des messages impossible.'))
          const msgs = (await mr.json()) as { id: string; author?: { id: string }; timestamp: string }[]
          const cutoff = Date.now() - 14 * 86_400_000
          const ids = msgs
            .filter((x) => x.id !== m.id && (!filterId || x.author?.id === filterId) && new Date(x.timestamp).getTime() > cutoff)
            .slice(0, n)
            .map((x) => x.id)
          if (ids.length >= 2) await rest(botId, `/channels/${m.channelId}/messages/bulk-delete`, { method: 'POST', body: { messages: ids } })
          else if (ids.length === 1) await rest(botId, `/channels/${m.channelId}/messages/${ids[0]}`, { method: 'DELETE' })
          await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE' })
          log('ok', `${ids.length} message(s) supprimé(s)`, guildName, guildId)
          break
        }
        case 'warn': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, 'Usage : `warn <membre> [raison]`'))
          const reason = argStr.replace(/<@!?\d+>|,,|\d{15,25}/g, '').trim() || null
          for (const uid of t) await logSanction(botId, guildId, guildName, cfg, 'warn', uid, modId, modName, reason)
          await reply(botId, m.channelId, `⚠️ ${t.length} warn(s) donné(s).`)
          break
        }
        case 'kick':
        case 'ban':
        case 'mute':
        case 'tempmute':
        case 'tempban':
        case 'unmute':
        case 'unban': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> ...\``))
          let dur: number | null = null
          let rest1 = argStr
          if (cmd === 'tempmute' || cmd === 'tempban') {
            const dtok = rest0.find((x) => parseDuration(x))
            dur = dtok ? parseDuration(dtok) : null
            if (!dur) return void (await reply(botId, m.channelId, 'Durée invalide (ex: 10m, 2h, 1d).'))
            rest1 = rest1.replace(dtok as string, '')
          }
          const reason = rest1.replace(/<@!?\d+>|,,|\d{15,25}/g, '').trim() || null
          for (const uid of t) {
            if (cmd === 'kick') {
              const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'DELETE', reason: reason ?? undefined })
              if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'kick', uid, modId, modName, reason)
              else log('warn', `kick ${uid} échoué (${r?.status ?? '?'})`, guildName, guildId)
            } else if (cmd === 'ban' || cmd === 'tempban') {
              const r = await settle(botId, `/guilds/${guildId}/bans/${uid}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: reason ?? undefined }, cmd === 'tempban' && dur ? { durationMs: dur, reason: 'tempban expiré' } : undefined)
              if (r && r.ok) {
                await logSanction(botId, guildId, guildName, cfg, 'ban', uid, modId, modName, reason)
              } else log('warn', `ban ${uid} échoué (${r?.status ?? '?'})`, guildName, guildId)
            } else if (cmd === 'unban') {
              const r = await settle(botId, `/guilds/${guildId}/bans/${uid}`, { method: 'DELETE', reason: reason ?? undefined })
              if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'unban', uid, modId, modName, reason)
            } else if (cmd === 'mute' || cmd === 'tempmute') {
              const ms = cmd === 'tempmute' && dur ? Math.min(dur, MAX_TIMEOUT_MS) : MAX_TIMEOUT_MS
              if (cfg.useTimeout || !cfg.muteRoleId) {
                const until = new Date(Date.now() + ms).toISOString()
                const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { communication_disabled_until: until }, reason: reason ?? undefined })
                if (r && r.ok) await logSanction(botId, guildId, guildName, cfg, 'mute', uid, modId, modName, reason)
                else log('warn', `mute ${uid} échoué (${r?.status ?? '?'})`, guildName, guildId)
              } else {
                const r = await settle(botId, `/guilds/${guildId}/members/${uid}/roles/${cfg.muteRoleId}`, { method: 'PUT', reason: reason ?? undefined }, cmd === 'tempmute' && dur ? { durationMs: dur, reason: 'tempmute expiré' } : undefined)
                if (r && r.ok) {
                  await logSanction(botId, guildId, guildName, cfg, 'mute', uid, modId, modName, reason)
                }
              }
            } else if (cmd === 'unmute') {
              if (cfg.useTimeout || !cfg.muteRoleId) await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { communication_disabled_until: null }, reason: reason ?? undefined })
              else await settle(botId, `/guilds/${guildId}/members/${uid}/roles/${cfg.muteRoleId}`, { method: 'DELETE', reason: reason ?? undefined })
              await logSanction(botId, guildId, guildName, cfg, 'unmute', uid, modId, modName, reason)
            }
          }
          await reply(botId, m.channelId, `✅ ${cmd} appliqué à ${t.length} membre(s).`)
          break
        }
        case 'addrole':
        case 'delrole': {
          const t = parseTargets(argStr)
          const roleTok = rest0[rest0.length - 1]
          const role = resolveRole(botId, guildId, roleTok || '')
          if (!t.length || !role) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> <rôle>\``))
          for (const uid of t) await settle(botId, `/guilds/${guildId}/members/${uid}/roles/${role.id}`, { method: cmd === 'addrole' ? 'PUT' : 'DELETE', reason: `${cmd} par ${modName}` })
          log('ok', `${cmd} ${role.name} → ${t.length} membre(s)`, guildName, guildId)
          await reply(botId, m.channelId, `✅ ${cmd === 'addrole' ? 'Rôle ajouté' : 'Rôle retiré'}.`)
          break
        }
        case 'derank': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, 'Usage : `derank <membre>`'))
          for (const uid of t) {
            const mr = await rest(botId, `/guilds/${guildId}/members/${uid}`)
            if (!mr || !mr.ok) continue
            const mem = (await mr.json()) as { roles: string[] }
            const roles = rolesByGuild.get(`${botId}:${guildId}`)
            const keep = mem.roles.filter((rid) => roles?.get(rid)?.managed || cfg.noderankRoleIds.includes(rid))
            await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { roles: keep }, reason: `derank par ${modName}` })
          }
          log('ok', `derank → ${t.length} membre(s)`, guildName, guildId)
          await reply(botId, m.channelId, `✅ Derank appliqué.`)
          break
        }
        case 'lock':
        case 'unlock': {
          const chId = parseTargets(argStr).length ? (/(\d{15,25})/.exec(argStr)?.[1] ?? m.channelId) : m.channelId
          await rest(botId, `/channels/${chId}/permissions/${guildId}`, {
            method: 'PUT',
            body: { type: 0, deny: cmd === 'lock' ? SEND_MESSAGES.toString() : '0', allow: '0' },
            reason: `${cmd} par ${modName}`
          })
          log('ok', `${cmd} salon ${chId}`, guildName, guildId)
          await reply(botId, m.channelId, cmd === 'lock' ? '🔒 Salon fermé.' : '🔓 Salon ouvert.')
          break
        }
        case 'sanctions': {
          const uid = parseTargets(argStr)[0]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `sanctions <membre>`'))
          const list = sanctionsOf(botId, guildId, uid)
          if (!list.length) return void (await reply(botId, m.channelId, 'Aucune sanction.'))
          const lines = list.slice(-15).map((s, i) => `\`${i + 1}\` ${s.kind}${s.reason ? ` · ${s.reason}` : ''} · <t:${Math.floor(s.at / 1000)}:R>`)
          await reply(botId, m.channelId, `📒 Sanctions de <@${uid}> (${list.length}) :\n${lines.join('\n')}`)
          break
        }
        case 'delsanction': {
          const uid = parseTargets(argStr)[0]
          const idx = parseInt(rest0[rest0.length - 1] || '0', 10)
          const list = uid ? sanctionsOf(botId, guildId, uid) : []
          if (!uid || !idx || idx > list.length) return void (await reply(botId, m.channelId, 'Usage : `del sanction <membre> <n>`'))
          list.splice(idx - 1, 1)
          persist()
          await reply(botId, m.channelId, '✅ Sanction supprimée.')
          break
        }
        case 'clearsanction': {
          const uid = parseTargets(argStr)[0]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `clear sanction <membre>`'))
          const b = botOf(botId)
          if (b.sanctions[guildId]) delete b.sanctions[guildId][uid]
          persist()
          await reply(botId, m.channelId, '✅ Casier vidé.')
          break
        }
        case 'clearallsanctions': {
          botOf(botId).sanctions[guildId] = {}
          persist()
          await reply(botId, m.channelId, '✅ Tous les casiers de ce serveur sont vidés.')
          break
        }

        // ---- settings ----
        case 'settings': {
          const yn = (b: boolean): string => (b ? 'on' : 'off')
          await reply(
            botId,
            m.channelId,
            [
              `⚙️ **Réglages** · ${guildName ?? guildId}`,
              `préfixe \`${cfg.prefix}\` · clear max ${cfg.clearLimit} · mute ${cfg.useTimeout ? 'timeout' : 'rôle'}`,
              `logs ${cfg.logChannelId ? `<#${cfg.logChannelId}>` : 'off'} · rôles mod : ${cfg.modRoleIds.length}`,
              `antispam ${yn(cfg.antispam)} (${cfg.antispamCount}/${cfg.antispamWindow}s) · antilink ${yn(cfg.antilink)} (${cfg.antilinkMode})`,
              `antimassmention ${yn(cfg.antimassmention)} (${cfg.antimassmentionCount}) · antibadword ${yn(cfg.antibadword)} (${cfg.badwords.length} mots)`,
              `punitions : ${cfg.punishments.map((p) => `${p.strikes}→${p.action}`).join(', ') || 'aucune'}`
            ].join('\n')
          )
          break
        }
        case 'prefix': {
          const p = (rest0[0] || '').slice(0, 5)
          if (!p) return void (await reply(botId, m.channelId, `Préfixe actuel : \`${cfg.prefix}\``))
          patchCfg(botId, guildId, { prefix: p })
          await reply(botId, m.channelId, `✅ Préfixe : \`${p}\``)
          break
        }
        case 'say': {
          if (argStr.trim()) {
            await reply(botId, m.channelId, argStr.trim())
            await rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE' })
          }
          break
        }
        case 'timeout': {
          const v = onoff(rest0[0])
          if (v === null) return void (await reply(botId, m.channelId, 'Usage : `timeout on/off`'))
          patchCfg(botId, guildId, { useTimeout: v })
          await reply(botId, m.channelId, `✅ Mutes via ${v ? 'timeout Discord' : 'rôle muet'}.`)
          break
        }
        case 'clearlimit': {
          const n = Math.min(Math.max(1, parseInt(rest0[0] || '0', 10) || 0), 100)
          if (!n) return void (await reply(botId, m.channelId, 'Usage : `clear limit <nombre>`'))
          patchCfg(botId, guildId, { clearLimit: n })
          await reply(botId, m.channelId, `✅ Limite de clear : ${n}`)
          break
        }
        case 'setmuterole': {
          const role = resolveRole(botId, guildId, rest0.join(' '))
          if (!role) return void (await reply(botId, m.channelId, 'Usage : `set muterole <rôle>`'))
          patchCfg(botId, guildId, { muteRoleId: role.id, useTimeout: false })
          await reply(botId, m.channelId, `✅ Rôle muet : ${role.name}`)
          break
        }
        case 'muterole': {
          const r = await rest(botId, `/guilds/${guildId}/roles`, { method: 'POST', body: { name: 'Muted', permissions: '0' }, reason: 'muterole' })
          if (!r || !r.ok) return void (await reply(botId, m.channelId, '❌ Création du rôle impossible (permissions ?).'))
          const role = (await r.json()) as { id: string }
          rolesByGuild.delete(`${botId}:${guildId}`)
          patchCfg(botId, guildId, { muteRoleId: role.id, useTimeout: false })
          await reply(botId, m.channelId, '✅ Rôle « Muted » créé et défini. Pense à lui retirer la parole dans tes salons.')
          break
        }

        // ---- automod ----
        case 'antispam': {
          const v = onoff(rest0[0])
          const sens = /^(\d+)\/(\d+)$/.exec(rest0[0] || '')
          if (v !== null) patchCfg(botId, guildId, { antispam: v })
          else if (sens) patchCfg(botId, guildId, { antispamCount: Number(sens[1]), antispamWindow: Number(sens[2]), antispam: true })
          else return void (await reply(botId, m.channelId, 'Usage : `antispam on/off` ou `antispam <n>/<sec>`'))
          await reply(botId, m.channelId, '✅ Antispam mis à jour.')
          break
        }
        case 'antilink': {
          const v = onoff(rest0[0])
          const mode = (rest0[0] || '').toLowerCase()
          if (v !== null) patchCfg(botId, guildId, { antilink: v })
          else if (mode === 'invite' || mode === 'all') patchCfg(botId, guildId, { antilinkMode: mode, antilink: true })
          else return void (await reply(botId, m.channelId, 'Usage : `antilink on/off` ou `antilink invite/all`'))
          await reply(botId, m.channelId, '✅ Antilink mis à jour.')
          break
        }
        case 'antimassmention': {
          const v = onoff(rest0[0])
          const n = parseInt(rest0[0] || '', 10)
          if (v !== null) patchCfg(botId, guildId, { antimassmention: v })
          else if (n > 0) patchCfg(botId, guildId, { antimassmentionCount: n, antimassmention: true })
          else return void (await reply(botId, m.channelId, 'Usage : `antimassmention on/off` ou `antimassmention <n>`'))
          await reply(botId, m.channelId, '✅ Antimassmention mis à jour.')
          break
        }
        case 'antibadword': {
          const v = onoff(rest0[0])
          if (v === null) return void (await reply(botId, m.channelId, 'Usage : `antibadword on/off`'))
          patchCfg(botId, guildId, { antibadword: v })
          await reply(botId, m.channelId, '✅ Antibadword mis à jour.')
          break
        }
        case 'badword': {
          const sub = (rest0[0] || '').toLowerCase()
          const word = rest0.slice(1).join(' ').trim().toLowerCase()
          if (sub === 'list') return void (await reply(botId, m.channelId, cfg.badwords.length ? `Mots interdits : ${cfg.badwords.join(', ')}` : 'Aucun mot interdit.'))
          if (sub === 'add' && word) {
            if (!cfg.badwords.includes(word)) patchCfg(botId, guildId, { badwords: [...cfg.badwords, word] })
            return void (await reply(botId, m.channelId, '✅ Mot ajouté.'))
          }
          if (sub === 'del' && word) {
            patchCfg(botId, guildId, { badwords: cfg.badwords.filter((w) => w !== word) })
            return void (await reply(botId, m.channelId, '✅ Mot retiré.'))
          }
          await reply(botId, m.channelId, 'Usage : `badword add/del <mot>` ou `badword list`')
          break
        }
        case 'clearbadwords': {
          patchCfg(botId, guildId, { badwords: [] })
          await reply(botId, m.channelId, '✅ Liste des mots interdits vidée.')
          break
        }
        case 'spam':
        case 'link': {
          // Per-channel antispam / antilink override. allow = force on, deny = force off, reset = follow guild.
          const sub = (rest0[0] || '').toLowerCase()
          const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
          const isSpam = cmd === 'spam'
          const label = isSpam ? 'Antispam' : 'Antilink'
          const ov = { ...((isSpam ? cfg.antispamOverrides : cfg.antilinkOverrides) ?? {}) }
          if (sub === 'allow') ov[ch] = true
          else if (sub === 'deny') ov[ch] = false
          else if (sub === 'reset') delete ov[ch]
          else return void (await reply(botId, m.channelId, `Usage : \`${cmd} allow/deny/reset [salon]\``))
          if (isSpam) patchCfg(botId, guildId, { antispamOverrides: ov })
          else patchCfg(botId, guildId, { antilinkOverrides: ov })
          const word = sub === 'allow' ? 'activé' : sub === 'deny' ? 'désactivé' : 'synchronisé avec le serveur'
          await reply(botId, m.channelId, `✅ ${label} ${word} sur <#${ch}>.`)
          break
        }

        // ---- strikes / punish ----
        case 'strike': {
          const trig = (rest0[0] || '').toLowerCase()
          const n = parseInt(rest0[1] || '', 10)
          const map: Record<string, keyof SvmGuildConfig['strikeWeights']> = { spam: 'spam', link: 'link', mention: 'mention', badword: 'badword' }
          if (map[trig] && n >= 0) {
            patchCfg(botId, guildId, { strikeWeights: { ...cfg.strikeWeights, [map[trig]]: n } })
            await reply(botId, m.channelId, `✅ ${trig} = ${n} strike(s).`)
          } else {
            const w = cfg.strikeWeights
            await reply(botId, m.channelId, `Strikes par infraction : spam ${w.spam} · link ${w.link} · mention ${w.mention} · badword ${w.badword}\nFenêtre : ${cfg.strikeWindow}s`)
          }
          break
        }
        case 'punish': {
          const ladder = [...cfg.punishments].sort((a, b) => a.strikes - b.strikes)
          await reply(botId, m.channelId, ladder.length ? `📊 Punitions :\n${ladder.map((p, i) => `\`${i + 1}\` ${p.strikes} strikes → ${p.action}${p.durationMs ? ` (${Math.round(p.durationMs / 60000)}min)` : ''}`).join('\n')}` : 'Aucune punition configurée.')
          break
        }
        case 'addpunish': {
          const strikes = parseInt(rest0[0] || '', 10)
          const action = (rest0[1] || '').toLowerCase()
          const dur = rest0[2] ? parseDuration(rest0[2]) : null
          if (!strikes || !['mute', 'kick', 'ban'].includes(action)) return void (await reply(botId, m.channelId, 'Usage : `add punish <strikes> <mute/kick/ban> [durée]`'))
          const punishments = [...cfg.punishments.filter((p) => p.strikes !== strikes), { strikes, action: action as SvmPunishment['action'], durationMs: dur }]
          patchCfg(botId, guildId, { punishments })
          await reply(botId, m.channelId, `✅ Punition : ${strikes} strikes → ${action}.`)
          break
        }
        case 'delpunish': {
          const ladder = [...cfg.punishments].sort((a, b) => a.strikes - b.strikes)
          const idx = parseInt(rest0[0] || '', 10)
          if (!idx || idx > ladder.length) return void (await reply(botId, m.channelId, 'Usage : `del punish <n>`'))
          const target = ladder[idx - 1]
          patchCfg(botId, guildId, { punishments: cfg.punishments.filter((p) => p.strikes !== target.strikes) })
          await reply(botId, m.channelId, '✅ Punition supprimée.')
          break
        }
        case 'punishsetup': {
          patchCfg(botId, guildId, { punishments: SVM_DEFAULT_PUNISHMENTS() })
          await reply(botId, m.channelId, '✅ Punitions par défaut rétablies (3→mute, 5→kick, 7→ban).')
          break
        }

        // ---- moderation extras ----
        case 'banlist': {
          const r = await rest(botId, `/guilds/${guildId}/bans?limit=100`)
          if (!r || !r.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const bans = (await r.json()) as { user: { id: string; username: string } }[]
          await reply(botId, m.channelId, bans.length ? `🔨 ${bans.length} ban(s) :\n${bans.slice(0, 20).map((b) => `• ${b.user.username} (${b.user.id})`).join('\n')}` : 'Aucun ban.')
          break
        }
        case 'unbanall': {
          const r = await rest(botId, `/guilds/${guildId}/bans?limit=1000`)
          if (!r || !r.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const bans = (await r.json()) as { user: { id: string } }[]
          let n = 0
          for (const b of bans.slice(0, 200)) {
            const d = await settle(botId, `/guilds/${guildId}/bans/${b.user.id}`, { method: 'DELETE', reason: `unbanall par ${modName}` })
            if (d && d.ok) n++
          }
          log('ok', `unbanall : ${n} débannis`, guildName, guildId)
          await reply(botId, m.channelId, `✅ ${n} membre(s) débanni(s).`)
          break
        }
        case 'lockall':
        case 'unlockall': {
          const r = await rest(botId, `/guilds/${guildId}/channels`)
          if (!r || !r.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const chans = (await r.json()) as { id: string; type: number }[]
          let n = 0
          for (const ch of chans.filter((c) => c.type === 0 || c.type === 5)) {
            const d = await rest(botId, `/channels/${ch.id}/permissions/${guildId}`, { method: 'PUT', body: { type: 0, deny: cmd === 'lockall' ? SEND_MESSAGES.toString() : '0', allow: '0' }, reason: `${cmd} par ${modName}` })
            if (d && d.ok) n++
          }
          log('ok', `${cmd} : ${n} salon(s)`, guildName, guildId)
          await reply(botId, m.channelId, cmd === 'lockall' ? `🔒 ${n} salon(s) fermé(s).` : `🔓 ${n} salon(s) ouvert(s).`)
          break
        }
        case 'slowmode': {
          const secs = parseDuration(rest0[0] || '') ? Math.round((parseDuration(rest0[0] || '') as number) / 1000) : parseInt(rest0[0] || '', 10) || 0
          const chId = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
          await rest(botId, `/channels/${chId}`, { method: 'PATCH', body: { rate_limit_per_user: Math.min(Math.max(0, secs), 21600) }, reason: `slowmode par ${modName}` })
          await reply(botId, m.channelId, `✅ Mode lent : ${Math.min(Math.max(0, secs), 21600)}s.`)
          break
        }
        case 'temprole':
        case 'untemprole': {
          const t = parseTargets(argStr)
          const role = resolveRole(botId, guildId, rest0.join(' '))
          if (!t.length || !role) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> <rôle> ${cmd === 'temprole' ? '<durée>' : ''}\``))
          if (cmd === 'temprole') {
            const dtok = rest0.find((x) => parseDuration(x))
            const dur = dtok ? parseDuration(dtok) : null
            if (!dur) return void (await reply(botId, m.channelId, 'Durée invalide (ex: 10m, 2h, 1d).'))
            for (const uid of t) {
              await settle(botId, `/guilds/${guildId}/members/${uid}/roles/${role.id}`, { method: 'PUT', reason: `temprole par ${modName}` }, { durationMs: dur, reason: 'temprole expiré' })
            }
            await reply(botId, m.channelId, `✅ Rôle temporaire ajouté à ${t.length} membre(s).`)
          } else {
            for (const uid of t) await settle(botId, `/guilds/${guildId}/members/${uid}/roles/${role.id}`, { method: 'DELETE', reason: `untemprole par ${modName}` })
            await reply(botId, m.channelId, `✅ Rôle retiré.`)
          }
          break
        }

        // ---- antiraid ----
        case 'antiupdate':
        case 'antichannel':
        case 'antiwebhook':
        case 'antiunban':
        case 'antibot': {
          const lvl = levelTok(rest0[0])
          if (!lvl) return void (await reply(botId, m.channelId, `Usage : \`${cmd} off/on/max\``))
          patchCfg(botId, guildId, { raid: { ...cfg.raid, [cmd]: lvl } })
          await reply(botId, m.channelId, `✅ ${cmd} : ${lvl}`)
          break
        }
        case 'antirole': {
          const scope = (rest0[0] || '').toLowerCase()
          if (scope === 'danger' || scope === 'all') {
            patchCfg(botId, guildId, { antiroleScope: scope, raid: { ...cfg.raid, antirole: cfg.raid.antirole === 'off' ? 'on' : cfg.raid.antirole } })
            await reply(botId, m.channelId, `✅ antirole : ${scope === 'danger' ? 'rôles dangereux' : 'tous les rôles'}`)
          } else {
            const lvl = levelTok(rest0[0])
            if (!lvl) return void (await reply(botId, m.channelId, 'Usage : `antirole off/on/max` ou `antirole danger/all`'))
            patchCfg(botId, guildId, { raid: { ...cfg.raid, antirole: lvl } })
            await reply(botId, m.channelId, `✅ antirole : ${lvl}`)
          }
          break
        }
        case 'antiban':
        case 'antieveryone':
        case 'antideco': {
          const lvl = levelTok(rest0[0])
          const sens = /^(\d+)\/(.+)$/.exec(rest0[0] || '')
          if (lvl) {
            patchCfg(botId, guildId, { raid: { ...cfg.raid, [cmd]: lvl } })
            await reply(botId, m.channelId, `✅ ${cmd} : ${lvl}`)
          } else if (sens && parseDuration(sens[2])) {
            const win = Math.round((parseDuration(sens[2]) as number) / 1000)
            const count = Number(sens[1])
            const keep: SvmGuardLevel = cfg.raid[cmd as SvmRaidFn] === 'off' ? 'on' : cfg.raid[cmd as SvmRaidFn]
            const patch =
              cmd === 'antiban'
                ? { antibanCount: count, antibanWindow: win }
                : cmd === 'antieveryone'
                  ? { antieveryoneCount: count, antieveryoneWindow: win }
                  : { antidecoCount: count, antidecoWindow: win }
            patchCfg(botId, guildId, { ...patch, raid: { ...cfg.raid, [cmd]: keep } })
            await reply(botId, m.channelId, `✅ ${cmd} : ${count} / ${win}s`)
          } else {
            await reply(botId, m.channelId, `Usage : \`${cmd} off/on/max\` ou \`${cmd} <nombre>/<durée>\``)
          }
          break
        }
        case 'antitoken': {
          const t = (rest0[0] || '').toLowerCase()
          const sens = /^(\d+)\/(.+)$/.exec(rest0[0] || '')
          if (t === 'on') patchCfg(botId, guildId, { antitoken: true, antitokenLock: false })
          else if (t === 'off') patchCfg(botId, guildId, { antitoken: false, antitokenLock: false })
          else if (t === 'lock') patchCfg(botId, guildId, { antitoken: true, antitokenLock: true })
          else if (sens && parseDuration(sens[2])) patchCfg(botId, guildId, { antitoken: true, antitokenCount: Number(sens[1]), antitokenWindow: Math.round((parseDuration(sens[2]) as number) / 1000) })
          else return void (await reply(botId, m.channelId, 'Usage : `antitoken on/off/lock` ou `antitoken <nombre>/<durée>`'))
          await reply(botId, m.channelId, '✅ antitoken mis à jour.')
          break
        }
        case 'creationlimit': {
          const t = (rest0[0] || '').toLowerCase()
          if (t === 'off' || t === '0') patchCfg(botId, guildId, { creationLimitMs: null })
          else {
            const d = parseDuration(rest0[0] || '')
            if (!d) return void (await reply(botId, m.channelId, 'Usage : `creation limit <durée>` (ex: 7d) ou `creation limit off`'))
            patchCfg(botId, guildId, { creationLimitMs: d })
          }
          await reply(botId, m.channelId, '✅ Limite de création mise à jour.')
          break
        }
        case 'secur': {
          const lvl = levelTok(rest0[0])
          if (lvl) {
            const raid = { ...cfg.raid }
            for (const f of SVM_RAID_FNS) raid[f] = lvl
            patchCfg(botId, guildId, { raid })
            await reply(botId, m.channelId, `✅ Antiraid réglé sur \`${lvl}\` pour toutes les protections.`)
          } else {
            const list = SVM_RAID_FNS.map((f) => `${f} \`${cfg.raid[f]}\``).join(' · ')
            await reply(
              botId,
              m.channelId,
              [
                `🛡️ **Antiraid** · ${guildName ?? guildId}`,
                list,
                `antitoken ${cfg.antitokenLock ? '`lock`' : cfg.antitoken ? '`on`' : '`off`'} (${cfg.antitokenCount}/${cfg.antitokenWindow}s) · creation limit ${cfg.creationLimitMs ? `${Math.round(cfg.creationLimitMs / 60000)}min` : 'off'}`,
                `antiban ${cfg.antibanCount}/${cfg.antibanWindow}s · antieveryone ${cfg.antieveryoneCount}/${cfg.antieveryoneWindow}s · antideco ${cfg.antidecoCount}/${cfg.antidecoWindow}s`,
                `whitelist ${cfg.whitelistIds.length} · blrank \`${cfg.blrank}\` (${cfg.blrankIds.length}, ${cfg.blrankScope}) · raidlog ${cfg.raidLogChannelId ? `<#${cfg.raidLogChannelId}>` : 'off'}`,
                `punitions : ${SVM_RAID_FNS.map((f) => `${f}→${cfg.raidPunish[f]}`).join(', ')}`
              ].join('\n')
            )
          }
          break
        }
        case 'blrank': {
          const sub = (rest0[0] || '').toLowerCase()
          const lvl = levelTok(sub)
          if (lvl) {
            patchCfg(botId, guildId, { blrank: lvl })
            await reply(botId, m.channelId, `✅ blacklist rank : ${lvl}`)
          } else if (sub === 'danger' || sub === 'all') {
            patchCfg(botId, guildId, { blrankScope: sub })
            await reply(botId, m.channelId, `✅ blacklist rank : ${sub === 'danger' ? 'rôles dangereux' : 'tous les rôles'}`)
          } else if (sub === 'add' || sub === 'del') {
            const ids = parseTargets(rest0.slice(1).join(' '))
            if (!ids.length) return void (await reply(botId, m.channelId, 'Usage : `blrank add/del <membre>`'))
            const next = sub === 'add' ? Array.from(new Set([...cfg.blrankIds, ...ids])) : cfg.blrankIds.filter((x) => !ids.includes(x))
            patchCfg(botId, guildId, { blrankIds: next })
            await reply(botId, m.channelId, `✅ blacklist rank : ${next.length} membre(s).`)
          } else {
            await reply(botId, m.channelId, cfg.blrankIds.length ? `📛 Blacklist rank (${cfg.blrankIds.length}) : ${cfg.blrankIds.map((x) => `<@${x}>`).join(', ')}` : 'Blacklist rank vide.')
          }
          break
        }
        case 'punition': {
          const action = (rest0[rest0.length - 1] || '').toLowerCase()
          const first = (rest0[0] || '').toLowerCase()
          if (!['derank', 'kick', 'ban'].includes(action)) return void (await reply(botId, m.channelId, 'Usage : `punition <protection/all> <derank/kick/ban>`'))
          if (first === 'all') {
            const rp = { ...cfg.raidPunish }
            for (const f of SVM_RAID_FNS) rp[f] = action as SvmRaidAction
            patchCfg(botId, guildId, { raidPunish: rp })
            await reply(botId, m.channelId, `✅ Punition de toutes les protections : ${action}.`)
          } else if (SVM_RAID_FNS.includes(first as SvmRaidFn)) {
            patchCfg(botId, guildId, { raidPunish: { ...cfg.raidPunish, [first]: action as SvmRaidAction } })
            await reply(botId, m.channelId, `✅ Punition ${first} : ${action}.`)
          } else {
            await reply(botId, m.channelId, `Protection inconnue. Au choix : ${SVM_RAID_FNS.join(', ')}, all.`)
          }
          break
        }
        case 'wl': {
          const ids: string[] = argStr.match(/\d{15,25}/g) ?? []
          if (!ids.length) {
            await reply(botId, m.channelId, cfg.whitelistIds.length ? `✅ Whitelist (${cfg.whitelistIds.length}) : ${cfg.whitelistIds.map((x) => `<@${x}>`).join(', ')}` : 'Whitelist vide.')
          } else {
            patchCfg(botId, guildId, { whitelistIds: Array.from(new Set([...cfg.whitelistIds, ...ids])) })
            await reply(botId, m.channelId, `✅ ${ids.length} ajouté(s) à la whitelist.`)
          }
          break
        }
        case 'unwl': {
          const ids: string[] = argStr.match(/\d{15,25}/g) ?? []
          if (!ids.length) return void (await reply(botId, m.channelId, 'Usage : `unwl <@membre/ID>`'))
          patchCfg(botId, guildId, { whitelistIds: cfg.whitelistIds.filter((x) => !ids.includes(x)) })
          await reply(botId, m.channelId, '✅ Retiré de la whitelist.')
          break
        }
        case 'clearwl': {
          patchCfg(botId, guildId, { whitelistIds: [] })
          await reply(botId, m.channelId, '✅ Whitelist vidée.')
          break
        }
        case 'clearwebhooks': {
          const r = await rest(botId, `/guilds/${guildId}/webhooks`)
          if (!r || !r.ok) return void (await reply(botId, m.channelId, '❌ Lecture des webhooks impossible.'))
          const hooks = (await r.json()) as { id: string }[]
          let n = 0
          for (const h of hooks) {
            const d = await rest(botId, `/webhooks/${h.id}`, { method: 'DELETE', reason: `clear webhooks par ${modName}` })
            if (d && d.ok) n++
          }
          log('ok', `clear webhooks : ${n} supprimé(s)`, guildName, guildId)
          await reply(botId, m.channelId, `✅ ${n} webhook(s) supprimé(s).`)
          break
        }
        case 'raidlog': {
          const v = onoff(rest0[0])
          if (v === true) {
            const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
            patchCfg(botId, guildId, { raidLogChannelId: ch })
            await reply(botId, m.channelId, `✅ Logs antiraid : <#${ch}>`)
          } else if (v === false) {
            patchCfg(botId, guildId, { raidLogChannelId: null })
            await reply(botId, m.channelId, '✅ Logs antiraid désactivés.')
          } else {
            await reply(botId, m.channelId, 'Usage : `raidlog on/off [salon]`')
          }
          break
        }
        case 'raidping': {
          const roles: string[] = argStr.match(/\d{15,25}/g) ?? []
          patchCfg(botId, guildId, { raidPingRoleIds: roles })
          await reply(botId, m.channelId, roles.length ? `✅ Rôles pingés en cas de raid : ${roles.length}.` : '✅ Plus aucun rôle pingé.')
          break
        }

        // ---- logs ----
        case 'modlog':
        case 'messagelog':
        case 'voicelog':
        case 'rolelog':
        case 'boostlog': {
          const field = (
            {
              modlog: 'modLogChannelId',
              messagelog: 'messageLogChannelId',
              voicelog: 'voiceLogChannelId',
              rolelog: 'roleLogChannelId',
              boostlog: 'boostLogChannelId'
            } as const
          )[cmd]
          const sub = (rest0[0] || '').toLowerCase()
          if (sub === 'settings') {
            await reply(botId, m.channelId, `${cmd} : ${cfg[field] ? `<#${cfg[field]}>` : 'off'}`)
            break
          }
          if (cmd === 'messagelog' && sub === 'verbose') {
            const vv = onoff(rest0[1])
            if (typeof vv !== 'boolean') {
              await reply(botId, m.channelId, 'Usage : `messagelog verbose on/off` (journal de diagnostic, visible dans les logs du bot sur l’app)')
              break
            }
            patchCfg(botId, guildId, { messageLogVerbose: vv })
            await reply(botId, m.channelId, vv ? '✅ Diagnostic messagelog activé : chaque message ignoré sera expliqué dans les logs du bot (dans l’app).' : '✅ Diagnostic messagelog désactivé.')
            break
          }
          const v = onoff(rest0[0])
          if (v === true) {
            const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
            const patch: Partial<SvmGuildConfig> = { [field]: ch }
            patchCfg(botId, guildId, patch)
            await reply(botId, m.channelId, `✅ ${cmd} : <#${ch}>`)
          } else if (v === false) {
            const patch: Partial<SvmGuildConfig> = { [field]: null }
            patchCfg(botId, guildId, patch)
            await reply(botId, m.channelId, `✅ ${cmd} désactivé.`)
          } else {
            await reply(botId, m.channelId, `Usage : \`${cmd} on/off [salon]\``)
          }
          break
        }
        case 'nolog': {
          const sub = (rest0[0] || '').toLowerCase()
          const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
          if (sub === 'add') {
            if (!cfg.noLogChannelIds.includes(ch)) patchCfg(botId, guildId, { noLogChannelIds: [...cfg.noLogChannelIds, ch] })
            await reply(botId, m.channelId, `✅ <#${ch}> ne sera plus loggé.`)
          } else if (sub === 'del') {
            patchCfg(botId, guildId, { noLogChannelIds: cfg.noLogChannelIds.filter((x) => x !== ch) })
            await reply(botId, m.channelId, `✅ <#${ch}> loggé à nouveau.`)
          } else {
            await reply(botId, m.channelId, cfg.noLogChannelIds.length ? `Salons sans logs : ${cfg.noLogChannelIds.map((x) => `<#${x}>`).join(' ')}` : 'Usage : `nolog add/del [salon]`')
          }
          break
        }
        case 'autoconfiglog': {
          const specs: { key: keyof SvmGuildConfig; name: string }[] = [
            { key: 'modLogChannelId', name: 'mod-logs' },
            { key: 'messageLogChannelId', name: 'message-logs' },
            { key: 'voiceLogChannelId', name: 'voice-logs' },
            { key: 'roleLogChannelId', name: 'role-logs' },
            { key: 'boostLogChannelId', name: 'boost-logs' },
            { key: 'raidLogChannelId', name: 'raid-logs' }
          ]
          const patch: Partial<SvmGuildConfig> = {}
          let n = 0
          for (const spec of specs) {
            const r = await rest(botId, `/guilds/${guildId}/channels`, { method: 'POST', body: { name: spec.name, type: 0 }, reason: 'autoconfiglog' })
            if (r && r.ok) {
              const ch = (await r.json()) as { id: string }
              ;(patch as Record<string, string>)[spec.key] = ch.id
              n++
            }
          }
          if (n) patchCfg(botId, guildId, patch)
          await reply(botId, m.channelId, n ? `✅ ${n} salon(s) de logs créés et configurés.` : '❌ Création impossible (permissions ?).')
          break
        }
        case 'boostembed': {
          const sub = (rest0[0] || '').toLowerCase()
          if (sub === 'test') {
            const gn = guildName ?? 'le serveur'
            const txt = cfg.boostEmbedText.replace(/\{user\}/g, `<@${m.authorId}>`).replace(/\{guild\}/g, gn)
            const target = cfg.boostLogChannelId ?? m.channelId
            await postEmbed(botId, target, '🎉 Merci du boost', txt, 0xec4899)
            await reply(botId, m.channelId, '✅ Embed de boost envoyé (test).')
          } else {
            const v = onoff(rest0[0])
            if (v === null) return void (await reply(botId, m.channelId, 'Usage : `boost embed on/off` ou `boost embed test`'))
            patchCfg(botId, guildId, { boostEmbed: v })
            await reply(botId, m.channelId, `✅ Embed de boost ${v ? 'activé' : 'désactivé'}.`)
          }
          break
        }
        case 'setboostembed': {
          const txt = argStr.trim()
          if (!txt) return void (await reply(botId, m.channelId, 'Usage : `set boostembed <texte>` · {user} et {guild} sont remplacés.'))
          patchCfg(botId, guildId, { boostEmbedText: txt.slice(0, 1000), boostEmbed: true })
          await reply(botId, m.channelId, '✅ Texte de l’embed de boost mis à jour.')
          break
        }

        // ---- utilities ----
        case 'serverinfo': {
          const gr = await rest(botId, `/guilds/${guildId}?with_counts=true`)
          if (!gr || !gr.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const g = (await gr.json()) as { name: string; id: string; icon?: string | null; owner_id: string; approximate_member_count?: number; approximate_presence_count?: number; premium_subscription_count?: number; premium_tier?: number }
          await postEmbed(botId, m.channelId, `ℹ️ ${g.name}`, '', cfg.embedColor, {
            thumbnail: iconUrl(g.id, g.icon ?? null) ?? undefined,
            fields: [
              { name: 'ID', value: g.id, inline: true },
              { name: 'Propriétaire', value: `<@${g.owner_id}>`, inline: true },
              { name: 'Membres', value: `${g.approximate_member_count ?? '?'} (${g.approximate_presence_count ?? '?'} en ligne)`, inline: true },
              { name: 'Boosts', value: `${g.premium_subscription_count ?? 0} (niveau ${g.premium_tier ?? 0})`, inline: true }
            ]
          })
          break
        }
        case 'vocinfo': {
          const members = await allMembers(botId, guildId)
          await postEmbed(botId, m.channelId, '🔊 Activité vocale', `Membres chargés : ${members.length}. (détail vocal limité par l’API bot)`, cfg.embedColor)
          break
        }
        case 'role': {
          const role = resolveRole(botId, guildId, rest0.join(' '))
          if (!role) return void (await reply(botId, m.channelId, 'Usage : `role <rôle>`'))
          await postEmbed(botId, m.channelId, `🎭 ${role.name}`, '', cfg.embedColor, {
            fields: [
              { name: 'ID', value: role.id, inline: true },
              { name: 'Position', value: String(role.position), inline: true },
              { name: 'Géré', value: role.managed ? 'oui' : 'non', inline: true },
              { name: 'Admin', value: (role.perms & PERM_ADMIN) === PERM_ADMIN ? 'oui' : 'non', inline: true }
            ]
          })
          break
        }
        case 'channel': {
          const chId = /(\d{15,25})/.exec(argStr)?.[1] ?? m.channelId
          const cr = await rest(botId, `/channels/${chId}`)
          if (!cr || !cr.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const ch = (await cr.json()) as { name: string; id: string; type: number; topic?: string; nsfw?: boolean }
          await postEmbed(botId, m.channelId, `#️⃣ ${ch.name}`, ch.topic ? `>>> ${ch.topic.slice(0, 1000)}` : '', cfg.embedColor, {
            fields: [
              { name: 'ID', value: ch.id, inline: true },
              { name: 'Type', value: String(ch.type), inline: true },
              { name: 'NSFW', value: ch.nsfw ? 'oui' : 'non', inline: true }
            ]
          })
          break
        }
        case 'user':
        case 'member': {
          const uid = parseTargets(argStr)[0] ?? m.authorId
          const ur = await rest(botId, `/users/${uid}`)
          if (!ur || !ur.ok) return void (await reply(botId, m.channelId, '❌ Utilisateur introuvable.'))
          const u = (await ur.json()) as { username: string; global_name?: string; id: string; avatar: string | null }
          const created = Math.floor(Number((BigInt(uid) >> 22n) + 1420070400000n) / 1000)
          const fields: EmbedField[] = [
            { name: 'ID', value: u.id, inline: true },
            { name: 'Nom', value: u.global_name ?? u.username, inline: true },
            { name: 'Compte créé', value: `<t:${created}:R>`, inline: true }
          ]
          if (cmd === 'member') {
            const mr = await rest(botId, `/guilds/${guildId}/members/${uid}`)
            if (mr && mr.ok) {
              const mem = (await mr.json()) as { joined_at?: string; roles: string[]; premium_since?: string | null }
              if (mem.joined_at) fields.push({ name: 'A rejoint', value: `<t:${Math.floor(new Date(mem.joined_at).getTime() / 1000)}:R>`, inline: true })
              fields.push({ name: 'Rôles', value: String(mem.roles.length), inline: true })
              if (mem.premium_since) fields.push({ name: 'Boost', value: 'Booste le serveur 💜', inline: true })
            }
          }
          const uAvatar = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256` : undefined
          await postEmbed(botId, m.channelId, `👤 ${u.global_name ?? u.username}`, '', cfg.embedColor, { fields, thumbnail: uAvatar })
          break
        }
        case 'pic':
        case 'avatar': {
          const uid = parseTargets(argStr)[0] ?? m.authorId
          const ur = await rest(botId, `/users/${uid}`)
          if (!ur || !ur.ok) return void (await reply(botId, m.channelId, '❌ Introuvable.'))
          const u = (await ur.json()) as { avatar: string | null }
          const url = u.avatar ? `https://cdn.discordapp.com/avatars/${uid}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=1024` : null
          if (!url) return void (await reply(botId, m.channelId, 'Pas d’avatar personnalisé.'))
          await rest(botId, `/channels/${m.channelId}/messages`, { method: 'POST', body: { embeds: [{ title: '🖼️ Avatar', image: { url }, color: cfg.embedColor }], allowed_mentions: { parse: [] } } })
          break
        }
        case 'banner': {
          const uid = parseTargets(argStr)[0] ?? m.authorId
          const ur = await rest(botId, `/users/${uid}`)
          if (!ur || !ur.ok) return void (await reply(botId, m.channelId, '❌ Introuvable.'))
          const u = (await ur.json()) as { banner: string | null }
          if (!u.banner) return void (await reply(botId, m.channelId, 'Pas de bannière.'))
          const url = `https://cdn.discordapp.com/banners/${uid}/${u.banner}.${u.banner.startsWith('a_') ? 'gif' : 'png'}?size=1024`
          await rest(botId, `/channels/${m.channelId}/messages`, { method: 'POST', body: { embeds: [{ title: '🏞️ Bannière', image: { url }, color: cfg.embedColor }], allowed_mentions: { parse: [] } } })
          break
        }
        case 'serverpic':
        case 'serverbanner': {
          const gr = await rest(botId, `/guilds/${guildId}`)
          if (!gr || !gr.ok) return void (await reply(botId, m.channelId, '❌ Lecture impossible.'))
          const g = (await gr.json()) as { icon: string | null; banner: string | null }
          const hash = cmd === 'serverpic' ? g.icon : g.banner
          if (!hash) return void (await reply(botId, m.channelId, cmd === 'serverpic' ? 'Pas d’icône.' : 'Pas de bannière.'))
          const url = `https://cdn.discordapp.com/${cmd === 'serverpic' ? 'icons' : 'banners'}/${guildId}/${hash}.png?size=1024`
          await rest(botId, `/channels/${m.channelId}/messages`, { method: 'POST', body: { embeds: [{ image: { url }, color: cfg.embedColor }], allowed_mentions: { parse: [] } } })
          break
        }
        case 'snipe': {
          const s = snipeByChannel.get(m.channelId)
          if (!s) return void (await reply(botId, m.channelId, 'Rien à sniper ici.'))
          await postEmbed(botId, m.channelId, '🔍 Dernier message supprimé', `**${s.authorName}** · <t:${Math.floor(s.at / 1000)}:R>\n${s.content || '*(vide)*'}`, cfg.embedColor)
          break
        }
        case 'emoji': {
          const e = /<(a)?:\w+:(\d+)>/.exec(argStr)
          if (!e) return void (await reply(botId, m.channelId, 'Usage : `emoji <émoji>`'))
          const url = `https://cdn.discordapp.com/emojis/${e[2]}.${e[1] ? 'gif' : 'png'}?size=256`
          await rest(botId, `/channels/${m.channelId}/messages`, { method: 'POST', body: { embeds: [{ image: { url }, color: cfg.embedColor }], allowed_mentions: { parse: [] } } })
          break
        }
        case 'boosters':
        case 'alladmins':
        case 'allbots':
        case 'botadmins':
        case 'rolemembers': {
          const members = await allMembers(botId, guildId)
          let picked: RawMember[]
          let title: string
          if (cmd === 'boosters') {
            picked = members.filter((mm) => mm.premium_since)
            title = '💜 Boosters'
          } else if (cmd === 'allbots') {
            picked = members.filter((mm) => mm.user.bot)
            title = '🤖 Bots'
          } else if (cmd === 'botadmins') {
            picked = members.filter((mm) => mm.user.bot && roleHasAdmin(botId, guildId, mm.roles))
            title = '🤖 Bots administrateurs'
          } else if (cmd === 'alladmins') {
            picked = members.filter((mm) => !mm.user.bot && roleHasAdmin(botId, guildId, mm.roles))
            title = '🛡️ Administrateurs'
          } else {
            const role = resolveRole(botId, guildId, rest0.join(' '))
            if (!role) return void (await reply(botId, m.channelId, 'Usage : `rolemembers <rôle>`'))
            picked = members.filter((mm) => mm.roles.includes(role.id))
            title = `🎭 Membres avec ${role.name}`
          }
          const names = picked.slice(0, 40).map((mm) => `<@${mm.user.id}>`).join(' ')
          await postEmbed(botId, m.channelId, `${title} (${picked.length})`, names || 'Aucun.', cfg.embedColor)
          break
        }

        // ---- moderation extras ----
        case 'cmute':
        case 'tempcmute':
        case 'uncmute': {
          const t = parseTargets(argStr)
          if (!t.length) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre> ...\``))
          const dtok = cmd === 'tempcmute' ? rest0.find((x) => parseDuration(x)) : undefined
          const dur = dtok ? parseDuration(dtok) : null
          if (cmd === 'tempcmute' && !dur) return void (await reply(botId, m.channelId, 'Durée invalide (ex: 10m).'))
          const ADD_REACTIONS = 1n << 6n
          for (const uid of t) {
            if (cmd === 'uncmute') {
              await settle(botId, `/channels/${m.channelId}/permissions/${uid}`, { method: 'DELETE', reason: `uncmute par ${modName}` })
            } else {
              await settle(botId, `/channels/${m.channelId}/permissions/${uid}`, { method: 'PUT', body: { type: 1, deny: (SEND_MESSAGES | ADD_REACTIONS).toString(), allow: '0' }, reason: `cmute par ${modName}` }, cmd === 'tempcmute' && dur ? { durationMs: dur, reason: 'cmute expiré' } : undefined)
            }
          }
          await reply(botId, m.channelId, cmd === 'uncmute' ? '✅ Cmute levé.' : '🔇 Cmute appliqué sur ce salon.')
          break
        }
        case 'mutelist': {
          if (!cfg.muteRoleId) return void (await reply(botId, m.channelId, 'Pas de rôle muet défini (les timeouts ne sont pas listables).'))
          const members = await allMembers(botId, guildId)
          const muted = members.filter((mm) => mm.roles.includes(cfg.muteRoleId as string))
          await postEmbed(botId, m.channelId, `🔇 Mutes (${muted.length})`, muted.slice(0, 40).map((mm) => `<@${mm.user.id}>`).join(' ') || 'Aucun.', cfg.embedColor)
          break
        }
        case 'unmuteall': {
          if (!cfg.muteRoleId) return void (await reply(botId, m.channelId, 'Pas de rôle muet défini.'))
          const members = await allMembers(botId, guildId)
          let n = 0
          for (const mm of members.filter((x) => x.roles.includes(cfg.muteRoleId as string))) {
            const d = await settle(botId, `/guilds/${guildId}/members/${mm.user.id}/roles/${cfg.muteRoleId}`, { method: 'DELETE', reason: `unmuteall par ${modName}` })
            if (d && d.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} membre(s) démuté(s).`)
          break
        }
        case 'noderank': {
          const sub = (rest0[0] || '').toLowerCase()
          const role = resolveRole(botId, guildId, rest0.slice(1).join(' '))
          if ((sub !== 'add' && sub !== 'del') || !role) return void (await reply(botId, m.channelId, 'Usage : `noderank add/del <rôle>`'))
          const next = sub === 'add' ? Array.from(new Set([...cfg.noderankRoleIds, role.id])) : cfg.noderankRoleIds.filter((x) => x !== role.id)
          patchCfg(botId, guildId, { noderankRoleIds: next })
          await reply(botId, m.channelId, `✅ Rôles protégés du derank : ${next.length}.`)
          break
        }
        case 'massiverole':
        case 'unmassiverole': {
          const roleIds = rest0.map((x) => resolveRole(botId, guildId, x)).filter(Boolean).map((r) => (r as RoleMeta).id)
          if (!roleIds.length) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <rôle> [rôle-cible]\``))
          const target = roleIds[0]
          const filterRole = roleIds[1] ?? null
          const members = await allMembers(botId, guildId)
          const list = members.filter((mm) => !mm.user.bot && (!filterRole || mm.roles.includes(filterRole)))
          let n = 0
          for (const mm of list.slice(0, 500)) {
            if (!store.running || !botEnabled(botId)) break
            const give = (): Promise<Response | null> => settle(botId, `/guilds/${guildId}/members/${mm.user.id}/roles/${target}`, { method: cmd === 'massiverole' ? 'PUT' : 'DELETE', reason: `${cmd} par ${modName}` })
            let d = await give()
            if (d?.status === 429) {
              const wait = Number(d.headers.get('retry-after')) || 1
              await new Promise((done) => setTimeout(done, wait * 1000))
              d = await give()
            }
            if (d && d.ok) n++
          }
          log('ok', `${cmd} : ${n} membre(s)`, guildName, guildId)
          await reply(botId, m.channelId, `✅ ${cmd === 'massiverole' ? 'Rôle ajouté à' : 'Rôle retiré de'} ${n} membre(s).`)
          break
        }
        case 'piconly': {
          const sub = (rest0[0] || '').toLowerCase()
          const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
          if (sub === 'add') {
            if (!cfg.picOnlyChannelIds.includes(ch)) patchCfg(botId, guildId, { picOnlyChannelIds: [...cfg.picOnlyChannelIds, ch] })
            await reply(botId, m.channelId, `✅ <#${ch}> est maintenant un salon à photos uniquement.`)
          } else if (sub === 'del') {
            patchCfg(botId, guildId, { picOnlyChannelIds: cfg.picOnlyChannelIds.filter((x) => x !== ch) })
            await reply(botId, m.channelId, `✅ <#${ch}> n’est plus restreint.`)
          } else {
            await reply(botId, m.channelId, 'Usage : `piconly add/del [salon]`')
          }
          break
        }
        case 'public': {
          const sub = (rest0[0] || '').toLowerCase()
          // Per-channel override: public allow/deny/reset [salon].
          if (sub === 'allow' || sub === 'deny' || sub === 'reset') {
            const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
            const ov = { ...(cfg.publicOverrides ?? {}) }
            if (sub === 'allow') ov[ch] = true
            else if (sub === 'deny') ov[ch] = false
            else delete ov[ch]
            patchCfg(botId, guildId, { publicOverrides: ov })
            const word = sub === 'allow' ? 'autorisées' : sub === 'deny' ? 'refusées' : 'synchronisées avec le serveur'
            return void (await reply(botId, m.channelId, `✅ Commandes publiques ${word} sur <#${ch}>.`))
          }
          const v = onoff(rest0[0])
          if (v === null) return void (await reply(botId, m.channelId, 'Usage : `public on/off` ou `public allow/deny/reset [salon]`'))
          patchCfg(botId, guildId, { publicCommands: v })
          await reply(botId, m.channelId, `✅ Commandes publiques ${v ? 'autorisées' : 'réservées au staff'}.`)
          break
        }
        case 'autopublish': {
          const v = onoff(rest0[0])
          if (v === null) return void (await reply(botId, m.channelId, 'Usage : `autopublish on/off`'))
          patchCfg(botId, guildId, { autopublish: v })
          await reply(botId, m.channelId, `✅ Publication automatique ${v ? 'activée' : 'désactivée'} dans les salons d’annonces.`)
          break
        }
        case 'autodelete': {
          // autodelete <moderation/snipe> command <on/off/durée> : delete the invoking command message.
          const kind = (rest0[1] || '').toLowerCase()
          const val = (rest0[2] || '').toLowerCase()
          if (kind === 'reply') return void (await reply(botId, m.channelId, 'ℹ️ Seule la suppression des commandes (`command`) est gérée pour l’instant.'))
          if (kind !== 'command' && kind !== 'commande') return void (await reply(botId, m.channelId, 'Usage : `autodelete moderation command <on/off/durée>`'))
          if (val === 'off' || val === 'false') {
            patchCfg(botId, guildId, { autodeleteCmdSec: undefined })
            return void (await reply(botId, m.channelId, '✅ Suppression automatique des commandes désactivée.'))
          }
          const ms = val === 'on' || val === 'true' ? 0 : parseDuration(val)
          if (ms === null || ms < 0) return void (await reply(botId, m.channelId, 'Usage : `autodelete moderation command <on/off/durée>`'))
          const secs = Math.round(ms / 1000)
          patchCfg(botId, guildId, { autodeleteCmdSec: secs })
          await reply(botId, m.channelId, secs === 0 ? '✅ Les commandes seront supprimées immédiatement.' : `✅ Les commandes seront supprimées après ${secs}s.`)
          break
        }
        case 'join':
        case 'leave': {
          const isJoin = cmd === 'join'
          const sub = (rest0[0] || '').toLowerCase()
          const valStr = rest0.slice(1).join(' ').trim()
          const off = /^(off|none|aucun|disable)$/i.test(valStr)
          if (sub === 'settings' || sub === '') {
            const lines = isJoin
              ? [
                  `**Message** : ${cfg.joinMessage ? `\`${cfg.joinMessage}\`` : 'aucun'}`,
                  `**Salon** : ${cfg.joinChannelId ? `<#${cfg.joinChannelId}>` : 'aucun'}`,
                  `**Autorole** : ${cfg.joinRoleIds?.length ? cfg.joinRoleIds.map((r) => `<@&${r}>`).join(' ') : 'aucun'}`,
                  `**DM** : ${cfg.joinDm ? `\`${cfg.joinDm}\`` : 'aucun'}`,
                  '',
                  'Réglages : `join message <texte/off>` · `join channel <salon/off>` · `join role add/del <rôle>` · `join dm <texte/off>` · `join test`',
                  'Variables : `{user}` `{username}` `{server}` `{count}`'
                ]
              : [
                  `**Message** : ${cfg.leaveMessage ? `\`${cfg.leaveMessage}\`` : 'aucun'}`,
                  `**Salon** : ${cfg.leaveChannelId ? `<#${cfg.leaveChannelId}>` : 'aucun'}`,
                  '',
                  'Réglages : `leave message <texte/off>` · `leave channel <salon/off>` · `leave test`',
                  'Variables : `{user}` `{username}` `{server}`'
                ]
            await postEmbed(botId, m.channelId, isJoin ? '👋 Arrivées' : '🚪 Départs', lines.join('\n'), cfg.embedColor)
            break
          }
          if (sub === 'message') {
            if (isJoin) patchCfg(botId, guildId, { joinMessage: off || !valStr ? null : valStr })
            else patchCfg(botId, guildId, { leaveMessage: off || !valStr ? null : valStr })
            await reply(botId, m.channelId, off || !valStr ? '✅ Message retiré.' : '✅ Message enregistré.')
            break
          }
          if (sub === 'channel') {
            const ch = /(\d{15,25})/.exec(valStr)?.[1] ?? (off ? null : m.channelId)
            if (isJoin) patchCfg(botId, guildId, { joinChannelId: ch })
            else patchCfg(botId, guildId, { leaveChannelId: ch })
            await reply(botId, m.channelId, ch ? `✅ Salon défini sur <#${ch}>.` : '✅ Salon retiré.')
            break
          }
          if (isJoin && sub === 'role') {
            const act = (rest0[1] || '').toLowerCase()
            const rid = /(\d{15,25})/.exec(rest0.slice(2).join(' '))?.[1]
            if ((act !== 'add' && act !== 'del') || !rid) return void (await reply(botId, m.channelId, 'Usage : `join role add/del <rôle>`'))
            const cur = cfg.joinRoleIds ?? []
            const next = act === 'add' ? Array.from(new Set([...cur, rid])) : cur.filter((x) => x !== rid)
            patchCfg(botId, guildId, { joinRoleIds: next })
            await reply(botId, m.channelId, act === 'add' ? `✅ <@&${rid}> sera donné à l’arrivée.` : `✅ <@&${rid}> retiré de l’autorole.`)
            break
          }
          if (isJoin && sub === 'dm') {
            patchCfg(botId, guildId, { joinDm: off || !valStr ? null : valStr })
            await reply(botId, m.channelId, off || !valStr ? '✅ DM de bienvenue retiré.' : '✅ DM de bienvenue enregistré.')
            break
          }
          if (sub === 'test') {
            const gn = guildName
            if (isJoin) {
              if (cfg.joinChannelId && cfg.joinMessage) await reply(botId, cfg.joinChannelId, fillPlaceholders(cfg.joinMessage, modId, modName, gn, null))
              if (cfg.joinDm) await sendDm(botId, modId, fillPlaceholders(cfg.joinDm, modId, modName, gn, null))
            } else if (cfg.leaveChannelId && cfg.leaveMessage) {
              await reply(botId, cfg.leaveChannelId, fillPlaceholders(cfg.leaveMessage, modId, modName, gn, null))
            }
            await reply(botId, m.channelId, '✅ Test envoyé.')
            break
          }
          await reply(botId, m.channelId, isJoin ? 'Usage : `join settings`' : 'Usage : `leave settings`')
          break
        }

        // ---- tickets ----
        case 'ticket': {
          const sub = (rest0[0] || '').toLowerCase()
          const tc = ticketCfgOf(botId, guildId)
          if (sub === 'panel') {
            const ch = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? m.channelId
            await rest(botId, `/channels/${ch}/messages`, {
              method: 'POST',
              body: {
                embeds: [{ title: '🎫 Besoin d’aide ?', description: 'Clique sur le bouton ci-dessous pour ouvrir un ticket avec le staff.', color: cfg.embedColor }],
                components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Ouvrir un ticket', custom_id: 'svmticket:open' }] }]
              }
            })
            await reply(botId, m.channelId, `✅ Panneau de tickets posté dans <#${ch}>.`)
            break
          }
          if (sub === 'category' || sub === 'categorie') {
            const id = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? null
            tc.categoryId = /^(off|none|aucun)$/i.test(rest0[1] || '') ? null : id
            persist()
            await reply(botId, m.channelId, tc.categoryId ? `✅ Catégorie des tickets : <#${tc.categoryId}>.` : '✅ Catégorie retirée (tickets créés à la racine).')
            break
          }
          if (sub === 'role') {
            const act = (rest0[1] || '').toLowerCase()
            const rid = /(\d{15,25})/.exec(rest0.slice(2).join(' '))?.[1]
            if ((act !== 'add' && act !== 'del') || !rid) return void (await reply(botId, m.channelId, 'Usage : `ticket role add/del <rôle>`'))
            tc.supportRoleIds = act === 'add' ? Array.from(new Set([...tc.supportRoleIds, rid])) : tc.supportRoleIds.filter((x) => x !== rid)
            persist()
            await reply(botId, m.channelId, act === 'add' ? `✅ <@&${rid}> voit les tickets.` : `✅ <@&${rid}> retiré du support.`)
            break
          }
          if (sub === 'log') {
            const id = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? null
            tc.logChannelId = /^(off|none|aucun)$/i.test(rest0[1] || '') ? null : id ?? m.channelId
            persist()
            await reply(botId, m.channelId, tc.logChannelId ? `✅ Logs des tickets dans <#${tc.logChannelId}>.` : '✅ Logs des tickets désactivés.')
            break
          }
          await postEmbed(
            botId,
            m.channelId,
            '🎫 Système de tickets',
            [
              `**Catégorie** : ${tc.categoryId ? `<#${tc.categoryId}>` : 'aucune'}`,
              `**Rôles support** : ${tc.supportRoleIds.length ? tc.supportRoleIds.map((r) => `<@&${r}>`).join(' ') : 'aucun'}`,
              `**Logs** : ${tc.logChannelId ? `<#${tc.logChannelId}>` : 'aucun'}`,
              `**Tickets ouverts au total** : ${tc.counter}`,
              '',
              'Réglages : `ticket panel [salon]` · `ticket category <catégorie/off>` · `ticket role add/del <rôle>` · `ticket log <salon/off>`',
              'Dans un ticket : `claim` · `rename <nom>` · `add/del <membre>` · `close [raison]`'
            ].join('\n'),
            cfg.embedColor
          )
          break
        }
        case 'claim': {
          const rec = botOf(botId).openTickets?.[m.channelId]
          if (!rec) return void (await reply(botId, m.channelId, 'Cette commande s’utilise dans un ticket.'))
          rec.claimedBy = modId
          persist()
          await reply(botId, m.channelId, `🙋 Ticket pris en charge par <@${modId}>.`)
          break
        }
        case 'rename': {
          if (!botOf(botId).openTickets?.[m.channelId]) return void (await reply(botId, m.channelId, 'Cette commande s’utilise dans un ticket.'))
          const name = argStr.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
          if (!name) return void (await reply(botId, m.channelId, 'Usage : `rename <nom>`'))
          await rest(botId, `/channels/${m.channelId}`, { method: 'PATCH', body: { name }, reason: 'ticket renommé' })
          await reply(botId, m.channelId, `✅ Ticket renommé en \`${name}\`.`)
          break
        }
        case 'add':
        case 'del': {
          if (!botOf(botId).openTickets?.[m.channelId]) return void (await reply(botId, m.channelId, 'Cette commande s’utilise dans un ticket.'))
          const uid = /(\d{15,25})/.exec(argStr)?.[1]
          if (!uid) return void (await reply(botId, m.channelId, `Usage : \`${cmd} <membre>\``))
          if (cmd === 'add') await rest(botId, `/channels/${m.channelId}/permissions/${uid}`, { method: 'PUT', body: { type: 1, allow: TICKET_ALLOW, deny: '0' }, reason: 'ticket add' })
          else await rest(botId, `/channels/${m.channelId}/permissions/${uid}`, { method: 'DELETE', reason: 'ticket del' })
          await reply(botId, m.channelId, cmd === 'add' ? `✅ <@${uid}> ajouté au ticket.` : `✅ <@${uid}> retiré du ticket.`)
          break
        }
        case 'close': {
          if (await closeTicket(botId, m.channelId, `<@${modId}>`, argStr.trim() || null)) break
          const mm2 = botOf(botId).openModmail?.[m.channelId]
          if (mm2) {
            delete botOf(botId).openModmail![m.channelId]
            persist()
            await sendDm(botId, mm2.userId, 'Ta conversation avec le staff a été fermée.')
            await reply(botId, m.channelId, '🔒 Modmail fermé dans 5 secondes…')
            setTimeout(() => void rest(botId, `/channels/${m.channelId}`, { method: 'DELETE', reason: 'modmail fermé' }).catch(() => {}), 5000)
            break
          }
          await reply(botId, m.channelId, 'Cette commande s’utilise dans un ticket ou un modmail.')
          break
        }
        case 'modmail': {
          const b = botOf(botId)
          b.modmail = b.modmail ?? {}
          const sub = (rest0[0] || '').toLowerCase()
          if (sub === 'off' || sub === 'disable') {
            delete b.modmail[guildId]
            persist()
            return void (await reply(botId, m.channelId, '✅ Modmail désactivé.'))
          }
          if (sub === 'category' || sub === 'categorie') {
            const id = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1] ?? null
            b.modmail[guildId] = { categoryId: id }
            persist()
            return void (await reply(botId, m.channelId, id ? `✅ Modmail activé, tickets sous <#${id}>.` : '✅ Modmail activé (salons à la racine).'))
          }
          if (sub === 'on' || sub === '' || sub === 'settings') {
            if (!b.modmail[guildId]) b.modmail[guildId] = { categoryId: null }
            persist()
            const conf = b.modmail[guildId]
            return void (await postEmbed(botId, m.channelId, '📬 Modmail', [`**État** : activé`, `**Catégorie** : ${conf.categoryId ? `<#${conf.categoryId}>` : 'aucune'}`, '', 'Les membres qui écrivent au bot en DM ouvrent un salon privé visible par les rôles mod. Réglages : `modmail category <catégorie>` · `modmail off` · `openmodmail <membre>`.'].join('\n'), cfg.embedColor))
          }
          await reply(botId, m.channelId, 'Usage : `modmail on/off` · `modmail category <catégorie>`')
          break
        }
        case 'openmodmail': {
          const b = botOf(botId)
          if (!b.modmail?.[guildId]) return void (await reply(botId, m.channelId, 'Active d’abord le modmail avec `modmail on`.'))
          const uid = /(\d{15,25})/.exec(argStr)?.[1]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `openmodmail <membre>`'))
          const existing = findModmailChannel(botId, guildId, uid)
          if (existing) return void (await reply(botId, m.channelId, `Un modmail est déjà ouvert : <#${existing}>.`))
          const mr = await rest(botId, `/guilds/${guildId}/members/${uid}`)
          const name = mr && mr.ok ? ((await mr.json()) as { user?: { username?: string } }).user?.username ?? 'membre' : 'membre'
          const ch = await openModmailChannel(botId, guildId, uid, name)
          await reply(botId, m.channelId, ch ? `✅ Modmail ouvert : <#${ch}>.` : '❌ Impossible d’ouvrir le modmail.')
          break
        }

        // ---- formulaires ----
        case 'formulaire': {
          const b = botOf(botId)
          b.forms = b.forms ?? {}
          const sub = (rest0[0] || '').toLowerCase()
          const guildForms = Object.values(b.forms).filter((f) => f.guildId === guildId)
          if (sub === 'create') {
            const parts = rest0.slice(1).join(' ').split('|').map((p) => p.trim()).filter(Boolean)
            const logCh = /(\d{15,25})/.exec(parts[0] || '')?.[1]
            const title = parts[1]
            const questions = parts.slice(2)
            if (!logCh || !title || !questions.length) return void (await reply(botId, m.channelId, 'Usage : `formulaire create <#salon-log> | Titre | Question 1 | Question 2 …` (max 5 questions)'))
            const id = Math.random().toString(36).slice(2, 6)
            b.forms[id] = { id, guildId, title: title.slice(0, 45), logChannelId: logCh, questions: questions.slice(0, 5) }
            persist()
            await reply(botId, m.channelId, `✅ Formulaire créé (id \`${id}\`, ${Math.min(questions.length, 5)} question(s)). Poste-le avec \`formulaire panel ${id} [salon]\`.`)
            break
          }
          if (sub === 'panel') {
            const id = rest0[1]
            const form = id ? b.forms[id] : undefined
            if (!form || form.guildId !== guildId) return void (await reply(botId, m.channelId, 'Formulaire introuvable. `formulaire list` pour les voir.'))
            const ch = /(\d{15,25})/.exec(rest0.slice(2).join(' '))?.[1] ?? m.channelId
            await rest(botId, `/channels/${ch}/messages`, {
              method: 'POST',
              body: {
                embeds: [{ title: `📋 ${form.title}`, description: 'Clique sur le bouton pour répondre.', color: cfg.embedColor }],
                components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Répondre', custom_id: `svmform:${form.id}` }] }]
              }
            })
            await reply(botId, m.channelId, `✅ Formulaire posté dans <#${ch}>.`)
            break
          }
          if (sub === 'del' || sub === 'delete') {
            const id = rest0[1]
            if (id && b.forms[id] && b.forms[id].guildId === guildId) {
              delete b.forms[id]
              persist()
              return void (await reply(botId, m.channelId, '✅ Formulaire supprimé.'))
            }
            return void (await reply(botId, m.channelId, 'Formulaire introuvable.'))
          }
          // list / default
          const list = guildForms.length ? guildForms.map((f) => `• \`${f.id}\` · ${f.title} (${f.questions.length} question(s), log <#${f.logChannelId}>)`).join('\n') : 'Aucun formulaire.'
          await postEmbed(botId, m.channelId, '📋 Formulaires', `${list}\n\n\`formulaire create <#salon-log> | Titre | Q1 | Q2 …\` · \`formulaire panel <id> [salon]\` · \`formulaire del <id>\``, cfg.embedColor)
          break
        }
        case 'perms': {
          const cp = botOf(botId).cmdPerms?.[guildId] ?? {}
          const entries = Object.entries(cp).filter(([, v]) => v.length)
          await postEmbed(botId, m.channelId, '🔐 Permissions par commande', entries.length ? entries.map(([k, v]) => `\`${k}\` : ${v.map((x) => `<@&${x}>`).join(' ')}`).join('\n') : `Rôles mod : ${cfg.modRoleIds.map((r) => `<@&${r}>`).join(' ') || 'aucun'}`, cfg.embedColor)
          break
        }
        case 'setperm': {
          const command = (rest0[0] || '').toLowerCase()
          const ids = rest0.slice(1).join(' ').match(/\d{15,25}/g) ?? []
          if (!command || !ids.length) return void (await reply(botId, m.channelId, 'Usage : `set perm <commande> <rôle/membre>`'))
          const b = botOf(botId)
          b.cmdPerms = b.cmdPerms ?? {}
          b.cmdPerms[guildId] = b.cmdPerms[guildId] ?? {}
          b.cmdPerms[guildId][command] = Array.from(new Set([...(b.cmdPerms[guildId][command] ?? []), ...ids]))
          persist()
          await reply(botId, m.channelId, `✅ Accès à \`${command}\` accordé.`)
          break
        }
        case 'delperm': {
          const ids: string[] = argStr.match(/\d{15,25}/g) ?? []
          const b = botOf(botId)
          const g = b.cmdPerms?.[guildId]
          if (g && ids.length) {
            for (const k of Object.keys(g)) g[k] = g[k].filter((x) => !ids.includes(x))
            persist()
          }
          await reply(botId, m.channelId, '✅ Permissions retirées.')
          break
        }
        case 'clearperms': {
          const b = botOf(botId)
          if (b.cmdPerms) delete b.cmdPerms[guildId]
          persist()
          await reply(botId, m.channelId, '✅ Toutes les permissions par commande ont été réinitialisées.')
          break
        }

        // ---- bot control ----
        case 'setname': {
          const name = argStr.trim()
          if (!name) return void (await reply(botId, m.channelId, 'Usage : `set name <nom>`'))
          const r = await rest(botId, '/users/@me', { method: 'PATCH', body: { username: name.slice(0, 32) } })
          await reply(botId, m.channelId, r && r.ok ? '✅ Nom du bot changé.' : '❌ Échec (limite de changement de nom ?).')
          break
        }
        case 'setpic':
        case 'setprofil': {
          const url = /(https?:\/\/\S+)/.exec(argStr)?.[1]
          const name = cmd === 'setprofil' ? argStr.replace(url ?? '', '').trim() : ''
          if (!url) return void (await reply(botId, m.channelId, `Usage : \`${cmd === 'setpic' ? 'set pic <lien>' : 'set profil <nom> <lien>'}\``))
          const data = await fetchDataUri(url)
          if (!data) return void (await reply(botId, m.channelId, '❌ Image illisible.'))
          const body: Record<string, string> = { avatar: data }
          if (cmd === 'setprofil' && name) body.username = name.slice(0, 32)
          const r = await rest(botId, '/users/@me', { method: 'PATCH', body })
          await reply(botId, m.channelId, r && r.ok ? '✅ Profil du bot mis à jour.' : '❌ Échec.')
          break
        }
        case 'theme': {
          const hex = /([0-9a-f]{6})/i.exec(argStr.replace(/^#/, ''))?.[1]
          if (!hex) return void (await reply(botId, m.channelId, 'Usage : `theme <couleur hex>` (ex: 8b5cf6)'))
          patchCfg(botId, guildId, { embedColor: parseInt(hex, 16) })
          await postEmbed(botId, m.channelId, '🎨 Thème', `Couleur des embeds mise à jour : #${hex}`, parseInt(hex, 16))
          break
        }
        case 'stream':
        case 'playto':
        case 'watch':
        case 'listen':
        case 'compet': {
          const map = { stream: 'STREAMING', playto: 'PLAYING', watch: 'WATCHING', listen: 'LISTENING', compet: 'COMPETING' } as const
          const ctrl = controlOf(botId)
          ctrl.activityType = map[cmd]
          ctrl.activityText = argStr.trim()
          persist()
          applyControl(botId)
          await reply(botId, m.channelId, `✅ Activité mise à jour (${map[cmd].toLowerCase()}).`)
          break
        }
        case 'removeactivity': {
          const ctrl = controlOf(botId)
          ctrl.activityText = ''
          persist()
          applyControl(botId)
          await reply(botId, m.channelId, '✅ Activité retirée.')
          break
        }
        case 'online':
        case 'idle':
        case 'dnd':
        case 'invisible': {
          const ctrl = controlOf(botId)
          ctrl.status = cmd
          persist()
          applyControl(botId)
          await reply(botId, m.channelId, `✅ Statut : ${cmd}.`)
          break
        }
        case 'serverlist': {
          const gs = guildsByBot.get(botId) ?? []
          await postEmbed(botId, m.channelId, `🌐 Serveurs du bot (${gs.length})`, gs.slice(0, 40).map((g) => `• ${g.name} (${g.id})`).join('\n') || 'Aucun.', cfg.embedColor)
          break
        }
        case 'invite': {
          const gid = /(\d{15,25})/.exec(argStr)?.[1] ?? guildId
          const cr = await rest(botId, `/guilds/${gid}/channels`)
          if (!cr || !cr.ok) return void (await reply(botId, m.channelId, '❌ Impossible.'))
          const chans = (await cr.json()) as { id: string; type: number }[]
          const text = chans.find((c) => c.type === 0)
          if (!text) return void (await reply(botId, m.channelId, '❌ Aucun salon textuel.'))
          const ir = await rest(botId, `/channels/${text.id}/invites`, { method: 'POST', body: { max_age: 0, max_uses: 0 } })
          if (!ir || !ir.ok) return void (await reply(botId, m.channelId, '❌ Création d’invitation impossible.'))
          const inv = (await ir.json()) as { code: string }
          await reply(botId, m.channelId, `🔗 https://discord.gg/${inv.code}`)
          break
        }
        case 'serverleave': {
          const gid = /(\d{15,25})/.exec(argStr)?.[1]
          if (!gid) return void (await reply(botId, m.channelId, 'Usage : `serverleave <ID serveur>`'))
          await rest(botId, `/users/@me/guilds/${gid}`, { method: 'DELETE', reason: `serverleave par ${modName}` })
          await reply(botId, m.channelId, '✅ Le bot a quitté ce serveur.')
          break
        }
        case 'mp': {
          const uid = parseTargets(argStr)[0]
          const text = argStr.replace(/<@!?\d+>|,,/g, '').replace(uid ?? '', '').trim()
          if (!uid || !text) return void (await reply(botId, m.channelId, 'Usage : `mp <membre> <message>`'))
          const ok = await dmUser(botId, uid, text)
          await reply(botId, m.channelId, ok ? '✅ MP envoyé.' : '❌ MP impossible (DM fermés ?).')
          break
        }
        case 'mainprefix': {
          const p = (rest0[0] || '').slice(0, 5)
          if (!p) return void (await reply(botId, m.channelId, `Préfixe par défaut : \`${controlOf(botId).mainPrefix}\``))
          controlOf(botId).mainPrefix = p
          persist()
          await reply(botId, m.channelId, `✅ Préfixe par défaut : \`${p}\` (pour les nouveaux serveurs).`)
          break
        }
        case 'bl': {
          const uid = parseTargets(argStr)[0]
          if (!uid) {
            const bl = botOf(botId).blacklist ?? []
            return void (await reply(botId, m.channelId, bl.length ? `⛔ Blacklist (${bl.length}) : ${bl.slice(0, 30).map((e) => `<@${e.id}>`).join(' ')}` : 'Blacklist vide.'))
          }
          const reason = argStr.replace(/<@!?\d+>|,,|\d{15,25}/g, '').trim() || null
          const b = botOf(botId)
          b.blacklist = b.blacklist ?? []
          if (!b.blacklist.some((e) => e.id === uid)) b.blacklist.push({ id: uid, reason })
          persist()
          let n = 0
          for (const g of guildsByBot.get(botId) ?? []) {
            const d = await settle(botId, `/guilds/${g.id}/bans/${uid}`, { method: 'PUT', body: { delete_message_seconds: 0 }, reason: `blacklist${reason ? ` · ${reason}` : ''}` })
            if (d && d.ok) n++
          }
          await reply(botId, m.channelId, `⛔ <@${uid}> blacklisté et banni de ${n} serveur(s).`)
          break
        }
        case 'unbl': {
          const uid = parseTargets(argStr)[0]
          if (!uid) return void (await reply(botId, m.channelId, 'Usage : `unbl <membre>`'))
          const b = botOf(botId)
          b.blacklist = (b.blacklist ?? []).filter((e) => e.id !== uid)
          persist()
          for (const g of guildsByBot.get(botId) ?? []) await settle(botId, `/guilds/${g.id}/bans/${uid}`, { method: 'DELETE', reason: 'retrait blacklist' })
          await reply(botId, m.channelId, `✅ <@${uid}> retiré de la blacklist et débanni partout.`)
          break
        }
        case 'blinfo': {
          const uid = parseTargets(argStr)[0]
          const e = (botOf(botId).blacklist ?? []).find((x) => x.id === uid)
          await reply(botId, m.channelId, e ? `⛔ <@${uid}> est blacklisté.${e.reason ? ` Raison : ${e.reason}` : ''}` : 'Ce membre n’est pas blacklisté.')
          break
        }
        case 'bllist': {
          const bl = botOf(botId).blacklist ?? []
          await postEmbed(botId, m.channelId, `⛔ Blacklist (${bl.length})`, bl.slice(0, 40).map((e) => `<@${e.id}>${e.reason ? ` · ${e.reason}` : ''}`).join('\n') || 'Vide.', cfg.embedColor)
          break
        }
        case 'clearbl': {
          const b = botOf(botId)
          b.blacklist = []
          persist()
          await reply(botId, m.channelId, '✅ Blacklist vidée.')
          break
        }

        // ---- community (interactive) ----
        case 'rolemenu': {
          const roleIds = rest0.map((x) => resolveRole(botId, guildId, x)).filter(Boolean).map((r) => (r as RoleMeta).id)
          if (!roleIds.length) return void (await reply(botId, m.channelId, 'Usage : `rolemenu <rôle> [rôle...]`'))
          const roles = rolesByGuild.get(`${botId}:${guildId}`)
          const rows: { type: number; components: { type: number; style: number; label: string; custom_id: string }[] }[] = []
          for (let i = 0; i < roleIds.length; i += 5) {
            rows.push({ type: 1, components: roleIds.slice(i, i + 5).map((rid) => ({ type: 2, style: 2, label: (roles?.get(rid)?.name ?? 'rôle').slice(0, 80), custom_id: `svmrole:${rid}` })) })
          }
          const r = await rest(botId, `/channels/${m.channelId}/messages`, { method: 'POST', body: { embeds: [{ title: '🎭 Menu de rôles', description: 'Clique pour obtenir ou retirer un rôle.', color: cfg.embedColor }], components: rows.slice(0, 5) } })
          if (r && r.ok) {
            const msg = (await r.json()) as { id: string }
            const b = botOf(botId)
            b.rolemenus = b.rolemenus ?? {}
            b.rolemenus[msg.id] = roleIds
            persist()
          }
          break
        }
        case 'suggestionsettings': {
          const ch = /(\d{15,25})/.exec(argStr)?.[1] ?? m.channelId
          patchCfg(botId, guildId, { suggestionChannelId: ch })
          await reply(botId, m.channelId, `✅ Salon de suggestions : <#${ch}>`)
          break
        }
        case 'suggestion': {
          if (!cfg.suggestionChannelId) return void (await reply(botId, m.channelId, 'Aucun salon de suggestions défini (`suggestion settings`).'))
          const text = argStr.trim()
          if (!text) return void (await reply(botId, m.channelId, 'Usage : `suggestion <message>`'))
          const r = await rest(botId, `/channels/${cfg.suggestionChannelId}/messages`, {
            method: 'POST',
            body: {
              embeds: [{ description: text, color: cfg.embedColor, footer: { text: `Suggestion de ${m.authorName}` } }],
              components: [{ type: 1, components: [{ type: 2, style: 3, label: '👍 0', custom_id: 'svmsug:up' }, { type: 2, style: 4, label: '👎 0', custom_id: 'svmsug:down' }] }]
            }
          })
          if (r && r.ok) {
            const msg = (await r.json()) as { id: string }
            const b = botOf(botId)
            b.suggestions = b.suggestions ?? {}
            b.suggestions[msg.id] = { guildId, up: [], down: [] }
            persist()
            await reply(botId, m.channelId, '✅ Suggestion postée.')
          }
          break
        }
        case 'leaderboardsuggestion': {
          const all = Object.entries(botOf(botId).suggestions ?? {}).filter(([, v]) => v.guildId === guildId)
          const top = all.map(([id, v]) => ({ id, score: v.up.length - v.down.length })).sort((a, b) => b.score - a.score).slice(0, 10)
          await postEmbed(botId, m.channelId, '🏆 Meilleures suggestions', top.length ? top.map((t, i) => `\`${i + 1}\` message ${t.id} · score ${t.score}`).join('\n') : 'Aucune suggestion.', cfg.embedColor)
          break
        }
        case 'reminder': {
          const dtok = rest0.find((x) => parseDuration(x))
          const dur = dtok ? parseDuration(dtok) : null
          const text = argStr.replace(dtok ?? '', '').trim()
          if (!dur || !text) return void (await reply(botId, m.channelId, 'Usage : `reminder <durée> <message>` (ex: 1h ...)'))
          const b = botOf(botId)
          b.reminders = b.reminders ?? []
          const rem: SvmReminder = { id: randomUUID(), guildId, channelId: m.channelId, text, at: Date.now() + dur, repeatMs: null }
          b.reminders.push(rem)
          persist()
          scheduleReminder(botId, rem)
          await reply(botId, m.channelId, `⏰ Rappel programmé dans ${Math.round(dur / 60000)} min.`)
          break
        }
        case 'reminderlist': {
          const rems = (botOf(botId).reminders ?? []).filter((r) => r.guildId === guildId)
          await postEmbed(botId, m.channelId, `⏰ Rappels (${rems.length})`, rems.slice(0, 20).map((r) => `• <t:${Math.floor(r.at / 1000)}:R> · ${r.text.slice(0, 80)}`).join('\n') || 'Aucun.', cfg.embedColor)
          break
        }
        case 'tempvoc': {
          const sub = (rest0[0] || '').toLowerCase()
          if (sub === 'off') {
            patchCfg(botId, guildId, { tempvocHubId: null })
            return void (await reply(botId, m.channelId, '✅ Vocaux temporaires désactivés.'))
          }
          const ch = /(\d{15,25})/.exec(argStr)?.[1]
          if (!ch) return void (await reply(botId, m.channelId, 'Usage : `tempvoc <ID salon vocal>` (salon « hub » à rejoindre) ou `tempvoc off`'))
          patchCfg(botId, guildId, { tempvocHubId: ch })
          await reply(botId, m.channelId, `✅ Rejoindre <#${ch}> créera un salon vocal temporaire.`)
          break
        }
        case 'custom': {
          const sub = (rest0[0] || '').toLowerCase()
          if (sub === 'del' && rest0[1]) {
            const b = botOf(botId)
            if (b.custom?.[guildId]) delete b.custom[guildId][rest0[1].toLowerCase()]
            persist()
            return void (await reply(botId, m.channelId, '✅ Commande custom supprimée.'))
          }
          if (sub === 'transfer') {
            const srcGuild = /(\d{15,25})/.exec(rest0.slice(1).join(' '))?.[1]
            const inGuild = srcGuild && guildsByBot.get(botId)?.some((g) => g.id === srcGuild)
            if (!srcGuild || !inGuild) return void (await reply(botId, m.channelId, 'Donne l’ID d’un serveur où le bot est présent : `custom transfer <ID>`'))
            const b = botOf(botId)
            const srcCustom = b.custom?.[srcGuild] ?? {}
            const n = Object.keys(srcCustom).length
            if (!n) return void (await reply(botId, m.channelId, 'Ce serveur n’a aucune commande custom à transférer.'))
            b.custom = b.custom ?? {}
            b.custom[guildId] = { ...(b.custom[guildId] ?? {}), ...srcCustom }
            persist()
            return void (await reply(botId, m.channelId, `✅ ${n} commande(s) custom transférée(s) depuis ce serveur.`))
          }
          const keyword = (rest0[0] || '').toLowerCase()
          const response = rest0.slice(1).join(' ').trim()
          if (!keyword || !response) return void (await reply(botId, m.channelId, 'Usage : `custom <mot-clé> <réponse>` ou `custom del <mot-clé>`'))
          const b = botOf(botId)
          b.custom = b.custom ?? {}
          b.custom[guildId] = b.custom[guildId] ?? {}
          b.custom[guildId][keyword] = response.slice(0, 1800)
          persist()
          await reply(botId, m.channelId, `✅ Commande \`${cfg.prefix}${keyword}\` créée.`)
          break
        }
        case 'customlist': {
          const cs = Object.keys(botOf(botId).custom?.[guildId] ?? {})
          await postEmbed(botId, m.channelId, `📝 Commandes custom (${cs.length})`, cs.length ? cs.map((k) => `\`${cfg.prefix}${k}\``).join(' ') : 'Aucune.', cfg.embedColor)
          break
        }
        case 'clearcustom': {
          const b = botOf(botId)
          if (b.custom) delete b.custom[guildId]
          persist()
          await reply(botId, m.channelId, '✅ Commandes custom supprimées.')
          break
        }

        // ---- backups (emoji) ----
        case 'emojibackup': {
          const name = (rest0[0] || 'default').toLowerCase().slice(0, 40)
          const er = await rest(botId, `/guilds/${guildId}/emojis`)
          if (!er || !er.ok) return void (await reply(botId, m.channelId, '❌ Lecture des émojis impossible.'))
          const emojis = (await er.json()) as { id: string; name: string; animated: boolean }[]
          const b = botOf(botId)
          b.emojiBackups = b.emojiBackups ?? {}
          b.emojiBackups[name] = emojis.map((e) => ({ name: e.name, url: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}` }))
          persist()
          await reply(botId, m.channelId, `✅ Backup émojis « ${name} » : ${emojis.length} émoji(s).`)
          break
        }
        case 'backuplist': {
          if ((rest0[0] || '').toLowerCase() === 'server' || (rest0[0] || '').toLowerCase() === 'serveur') {
            const sbk = botOf(botId).serverBackups ?? {}
            const sn = Object.values(sbk).filter((b) => b.guildId === guildId)
            await postEmbed(botId, m.channelId, `💾 Backups serveur (${sn.length})`, sn.map((b) => `• ${b.name} · ${b.roles.length} rôle(s), ${b.channels.length} salon(s), ${new Date(b.at).toLocaleDateString('fr-FR')}`).join('\n') || 'Aucune.', cfg.embedColor)
            break
          }
          const bks = botOf(botId).emojiBackups ?? {}
          const names = Object.keys(bks)
          await postEmbed(botId, m.channelId, `💾 Backups émojis (${names.length})`, names.map((n) => `• ${n} (${bks[n].length})`).join('\n') || 'Aucune.', cfg.embedColor)
          break
        }
        case 'serverbackup': {
          const name = (rest0[0] || 'default').toLowerCase().slice(0, 40)
          const rr = await rest(botId, `/guilds/${guildId}/roles`)
          const cr = await rest(botId, `/guilds/${guildId}/channels`)
          if (!rr || !rr.ok || !cr || !cr.ok) return void (await reply(botId, m.channelId, '❌ Lecture du serveur impossible.'))
          const roles = (await rr.json()) as { id: string; name: string; color: number; hoist: boolean; permissions: string; mentionable: boolean; managed: boolean }[]
          const channels = (await cr.json()) as { id: string; name: string; type: number; topic: string | null; nsfw?: boolean; parent_id: string | null; bitrate?: number; user_limit?: number; position: number }[]
          const idToName = new Map(channels.map((c) => [c.id, c.name]))
          const backup: ServerBackup = {
            name,
            guildId,
            at: Date.now(),
            roles: roles
              .filter((r) => r.id !== guildId && !r.managed)
              .map((r) => ({ name: r.name, color: r.color, hoist: r.hoist, permissions: r.permissions, mentionable: r.mentionable })),
            channels: channels
              .sort((a, b) => a.position - b.position)
              .map((c) => ({ name: c.name, type: c.type, topic: c.topic ?? null, nsfw: !!c.nsfw, parentName: c.parent_id ? idToName.get(c.parent_id) ?? null : null, bitrate: c.bitrate, userLimit: c.user_limit }))
          }
          const b = botOf(botId)
          b.serverBackups = b.serverBackups ?? {}
          b.serverBackups[`${guildId}:${name}`] = backup
          persist()
          await reply(botId, m.channelId, `✅ Backup serveur « ${name} » : ${backup.roles.length} rôle(s), ${backup.channels.length} salon(s).`)
          break
        }
        case 'deleteserverbackup': {
          const name = (rest0[0] || '').toLowerCase()
          const b = botOf(botId)
          if (b.serverBackups) delete b.serverBackups[`${guildId}:${name}`]
          persist()
          await reply(botId, m.channelId, '✅ Backup serveur supprimée.')
          break
        }
        case 'loadserverbackup': {
          const name = (rest0[0] || 'default').toLowerCase()
          const backup = botOf(botId).serverBackups?.[`${guildId}:${name}`]
          if (!backup) return void (await reply(botId, m.channelId, 'Backup introuvable. `backup list server` pour les voir.'))
          // Non-destructive restore: only (re)create roles and channels missing by name; nothing is deleted.
          await reply(botId, m.channelId, '♻️ Restauration en cours (création de ce qui manque, rien n’est supprimé)…')
          const rr = await rest(botId, `/guilds/${guildId}/roles`)
          const cr = await rest(botId, `/guilds/${guildId}/channels`)
          const curRoleNames = new Set(rr && rr.ok ? ((await rr.json()) as { name: string }[]).map((r) => r.name) : [])
          const curChannels = cr && cr.ok ? ((await cr.json()) as { id: string; name: string; type: number }[]) : []
          const curChannelNames = new Set(curChannels.map((c) => c.name))
          let rolesN = 0
          for (const r of backup.roles) {
            if (curRoleNames.has(r.name)) continue
            const res = await rest(botId, `/guilds/${guildId}/roles`, { method: 'POST', body: { name: r.name, color: r.color, hoist: r.hoist, permissions: r.permissions, mentionable: r.mentionable }, reason: `restore ${name}` })
            if (res && res.ok) rolesN++
          }
          // Categories first, so channels can reference their parent by the fresh id.
          const catIdByName = new Map<string, string>()
          for (const c of curChannels) if (c.type === 4) catIdByName.set(c.name, c.id)
          let chN = 0
          for (const c of backup.channels.filter((x) => x.type === 4)) {
            if (curChannelNames.has(c.name)) continue
            const res = await rest(botId, `/guilds/${guildId}/channels`, { method: 'POST', body: { name: c.name, type: 4 }, reason: `restore ${name}` })
            if (res && res.ok) {
              const nc = (await res.json()) as { id: string }
              catIdByName.set(c.name, nc.id)
              chN++
            }
          }
          for (const c of backup.channels.filter((x) => x.type !== 4)) {
            if (curChannelNames.has(c.name)) continue
            const body: Record<string, unknown> = { name: c.name, type: c.type, topic: c.topic ?? undefined, nsfw: c.nsfw }
            if (c.parentName && catIdByName.has(c.parentName)) body.parent_id = catIdByName.get(c.parentName)
            if (c.type === 2) {
              if (c.bitrate) body.bitrate = c.bitrate
              if (c.userLimit) body.user_limit = c.userLimit
            }
            const res = await rest(botId, `/guilds/${guildId}/channels`, { method: 'POST', body, reason: `restore ${name}` })
            if (res && res.ok) chN++
          }
          await reply(botId, m.channelId, `✅ Restauration terminée : ${rolesN} rôle(s) et ${chN} salon(s) recréé(s). Les éléments déjà présents n’ont pas été touchés.`)
          break
        }
        case 'loademojibackup': {
          const name = (rest0[0] || 'default').toLowerCase()
          const bk = botOf(botId).emojiBackups?.[name]
          if (!bk) return void (await reply(botId, m.channelId, 'Backup introuvable.'))
          let n = 0
          for (const e of bk.slice(0, 50)) {
            const data = await fetchDataUri(e.url)
            if (!data) continue
            const d = await rest(botId, `/guilds/${guildId}/emojis`, { method: 'POST', body: { name: e.name, image: data }, reason: `load backup ${name}` })
            if (d && d.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} émoji(s) restauré(s) depuis « ${name} ».`)
          break
        }
        case 'deleteemojibackup': {
          const name = (rest0[0] || '').toLowerCase()
          const b = botOf(botId)
          if (b.emojiBackups) delete b.emojiBackups[name]
          persist()
          await reply(botId, m.channelId, '✅ Backup supprimée.')
          break
        }

        case 'create': {
          const em = /<(a)?:(\w+):(\d+)>/.exec(argStr)
          if (!em) {
            await reply(botId, m.channelId, 'Donne un émoji (nitro ou d’un autre serveur) : `create <émoji> [nom]`')
            break
          }
          const animated = em[1] === 'a'
          const srcName = em[2]
          const emojiId = em[3]
          const name = (argStr.replace(em[0], '').trim() || srcName).replace(/[^\w]/g, '').slice(0, 32) || srcName
          try {
            const img = await fetch(`https://cdn.discordapp.com/emojis/${emojiId}.${animated ? 'gif' : 'png'}`)
            if (!img.ok) throw new Error('cdn')
            const b64 = Buffer.from(await img.arrayBuffer()).toString('base64')
            const dataUri = `data:image/${animated ? 'gif' : 'png'};base64,${b64}`
            const r = await rest(botId, `/guilds/${guildId}/emojis`, { method: 'POST', body: { name, image: dataUri }, reason: `create par ${modName}` })
            if (r && r.ok) {
              const e = (await r.json()) as { id: string; name: string }
              await reply(botId, m.channelId, `✅ Émoji ajouté : <${animated ? 'a' : ''}:${e.name}:${e.id}>`)
            } else await reply(botId, m.channelId, '❌ Échec (limite d’émojis atteinte ou permission manquante ?).')
          } catch {
            await reply(botId, m.channelId, '❌ Impossible de récupérer l’image de l’émoji.')
          }
          break
        }

        case 'addbutton':
        case 'delbutton': {
          if (!m.referenceMessageId) return void (await reply(botId, m.channelId, 'Réponds au message du bot où ajouter/retirer le bouton.'))
          const url = /(https?:\/\/\S+)/.exec(argStr)?.[1]
          if (cmd === 'addbutton' && !url) return void (await reply(botId, m.channelId, 'Usage : `add button <lien> [texte]` (en réponse à un message du bot)'))
          const mr = await rest(botId, `/channels/${m.channelId}/messages/${m.referenceMessageId}`)
          if (!mr || !mr.ok) return void (await reply(botId, m.channelId, '❌ Message introuvable.'))
          type BtnRow = { type: number; components: { type: number; style?: number; url?: string; label?: string }[] }
          const target = (await mr.json()) as { components?: BtnRow[] }
          let rows: BtnRow[] = target.components ?? []
          if (cmd === 'addbutton') {
            const label = argStr.replace(url ?? '', '').trim().slice(0, 80) || 'Lien'
            if (rows.length >= 5) return void (await reply(botId, m.channelId, '❌ Ce message a déjà 5 rangées de boutons.'))
            rows = [...rows, { type: 1, components: [{ type: 2, style: 5, label, url: url! }] }]
          } else {
            rows = rows
              .map((row) => ({ ...row, components: row.components.filter((c) => !(c.type === 2 && c.style === 5 && (!url || c.url === url))) }))
              .filter((row) => row.components.length)
          }
          const pr = await rest(botId, `/channels/${m.channelId}/messages/${m.referenceMessageId}`, { method: 'PATCH', body: { components: rows } })
          await reply(botId, m.channelId, pr && pr.ok ? (cmd === 'addbutton' ? '✅ Bouton ajouté.' : '✅ Bouton(s) retiré(s).') : '❌ Échec (le message doit appartenir au bot).')
          break
        }
        case 'newsticker': {
          if (!m.referenceMessageId) return void (await reply(botId, m.channelId, 'Réponds à un message contenant un sticker ou une image : `newsticker [nom]`'))
          const sr = await rest(botId, `/channels/${m.channelId}/messages/${m.referenceMessageId}`)
          if (!sr || !sr.ok) return void (await reply(botId, m.channelId, '❌ Message source introuvable.'))
          const src = (await sr.json()) as { sticker_items?: { id: string; name: string }[]; attachments?: { url: string; filename: string }[] }
          const sticker = src.sticker_items?.[0]
          const att = src.attachments?.[0]
          const srcUrl = sticker ? `https://media.discordapp.net/stickers/${sticker.id}.png` : att?.url
          if (!srcUrl) return void (await reply(botId, m.channelId, 'Le message source doit contenir un sticker ou une image.'))
          const name = (argStr.trim() || sticker?.name || 'sticker').replace(/[^\w -]/g, '').slice(0, 30).padEnd(2, '_')
          try {
            const img = await fetch(srcUrl)
            if (!img.ok) throw new Error('cdn')
            const bytes = new Uint8Array(await img.arrayBuffer())
            const token = revealBot(botId)
            if (!token) throw new Error('token')
            const form = new FormData()
            form.append('name', name)
            form.append('tags', '🙂')
            form.append('description', '')
            form.append('file', new Blob([bytes], { type: 'image/png' }), 'sticker.png')
            const r = await fetch(`${DISCORD_API}/guilds/${guildId}/stickers`, { method: 'POST', headers: { Authorization: `Bot ${token}`, 'X-Audit-Log-Reason': `newsticker par ${modName}` }, body: form })
            await reply(botId, m.channelId, r.ok ? `✅ Sticker « ${name} » créé.` : '❌ Échec (format PNG/APNG ≤ 512 Ko requis, ou limite atteinte).')
          } catch {
            await reply(botId, m.channelId, '❌ Impossible de créer le sticker.')
          }
          break
        }

        case 'restrict':
        case 'unrestrict': {
          const em = /<a?:\w+:(\d+)>/.exec(argStr)
          if (!em) {
            await reply(botId, m.channelId, 'Donne un émoji du serveur : `restrict <émoji> <rôle...>`')
            break
          }
          const emojiId = em[1]
          const roleIds = cmd === 'restrict' ? (argStr.replace(em[0], '').match(/\d{15,25}/g) ?? []) : []
          if (cmd === 'restrict' && roleIds.length === 0) {
            await reply(botId, m.channelId, 'Donne au moins un rôle : `restrict <émoji> <rôle>`')
            break
          }
          const r = await rest(botId, `/guilds/${guildId}/emojis/${emojiId}`, { method: 'PATCH', body: { roles: roleIds }, reason: `${cmd} par ${modName}` })
          if (r && r.ok) await reply(botId, m.channelId, cmd === 'restrict' ? `✅ Émoji réservé à ${roleIds.map((x) => `<@&${x}>`).join(', ')}.` : '✅ Émoji de nouveau accessible à tous.')
          else await reply(botId, m.channelId, '❌ Échec (l’émoji doit être du serveur).')
          break
        }

        case 'autoreact': {
          const sub = (rest0[0] || '').toLowerCase()
          const b = botOf(botId)
          const g = b.guilds[guildId]
          if (sub === 'list') {
            const map = g?.autoreacts ?? {}
            const lines = Object.entries(map).map(([ch, es]) => `<#${ch}> : ${es.join(' ')}`)
            await reply(botId, m.channelId, lines.length ? `Autoreacts :\n${lines.join('\n')}` : 'Aucun autoreact.')
            break
          }
          const chMM = /<#(\d+)>/.exec(rest0[1] || '') ?? (/^\d{15,25}$/.test(rest0[1] || '') ? [rest0[1], rest0[1]] : null)
          const chId = chMM ? chMM[1] : null
          const emTok = rest0.slice(2).join(' ').trim()
          const em = /<a?:\w+:\d+>/.exec(emTok)
          const emoji = em ? `${/<a?:(\w+):(\d+)>/.exec(em[0])![1]}:${/<a?:(\w+):(\d+)>/.exec(em[0])![2]}` : /[^\u0000-\u007F]/.test(emTok) ? emTok : null
          if ((sub === 'add' || sub === 'del') && (!chId || !emoji)) {
            await reply(botId, m.channelId, 'Usage : `autoreact add/del <salon> <émoji>` · `autoreact list`')
            break
          }
          if (g) {
            g.autoreacts = g.autoreacts ?? {}
            if (sub === 'add') {
              const arr = g.autoreacts[chId as string] ?? []
              if (!arr.includes(emoji as string)) arr.push(emoji as string)
              g.autoreacts[chId as string] = arr
              persist()
              await reply(botId, m.channelId, `✅ Autoreact ajouté sur <#${chId}>.`)
            } else if (sub === 'del') {
              const arr = (g.autoreacts[chId as string] ?? []).filter((x) => x !== emoji)
              if (arr.length) g.autoreacts[chId as string] = arr
              else delete g.autoreacts[chId as string]
              persist()
              await reply(botId, m.channelId, `✅ Autoreact retiré de <#${chId}>.`)
            } else {
              await reply(botId, m.channelId, 'Usage : `autoreact add/del <salon> <émoji>` · `autoreact list`')
            }
          }
          break
        }

        case 'voicekick': {
          const ids: string[] = argStr.match(/\d{15,25}/g) ?? []
          if (!ids.length) {
            await reply(botId, m.channelId, 'Usage : `voicekick <membre...>`')
            break
          }
          let n = 0
          for (const uid of ids) {
            const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { channel_id: null }, reason: `voicekick par ${modName}` })
            if (r && r.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} membre(s) déconnecté(s) du vocal.`)
          break
        }

        case 'cleanup': {
          const chRef = (t: string | undefined): string | null => {
            const mm = /<#(\d+)>/.exec(t || '')
            if (mm) return mm[1]
            if (/^\d{15,25}$/.test(t || '')) return t as string
            return null
          }
          const target = chRef(rest0[0]) ?? voiceMembers.get(`${botId}:${guildId}`)?.get(m.authorId) ?? null
          if (!target) {
            await reply(botId, m.channelId, 'Précise un salon vocal, ou rejoins-en un : `cleanup <salon>`')
            break
          }
          const occ = voiceOccupants(botId, guildId, target)
          let n = 0
          for (const uid of occ) {
            const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { channel_id: null }, reason: `cleanup par ${modName}` })
            if (r && r.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} membre(s) déconnecté(s) de <#${target}>.`)
          break
        }

        case 'voicemove': {
          const refs = (argStr.match(/<#(\d+)>/g) ?? []).map((x) => x.replace(/\D/g, '')).concat(argStr.match(/(?<!#)\b\d{15,25}\b/g) ?? [])
          const uniq = Array.from(new Set(refs))
          if (uniq.length < 2) {
            await reply(botId, m.channelId, 'Usage : `voicemove <salon départ> <salon arrivée>`')
            break
          }
          const [from, to] = uniq
          const occ = voiceOccupants(botId, guildId, from)
          let n = 0
          for (const uid of occ) {
            const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { channel_id: to }, reason: `voicemove par ${modName}` })
            if (r && r.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} membre(s) déplacé(s) de <#${from}> vers <#${to}>.`)
          break
        }

        case 'bringall': {
          const mm = /<#(\d+)>/.exec(rest0[0] || '') ?? (/^\d{15,25}$/.test(rest0[0] || '') ? [rest0[0], rest0[0]] : null)
          const to = mm ? mm[1] : null
          if (!to) {
            await reply(botId, m.channelId, 'Usage : `bringall <salon vocal>`')
            break
          }
          const gm = voiceMembers.get(`${botId}:${guildId}`)
          const all = gm ? Array.from(gm.entries()).filter(([, ch]) => ch && ch !== to).map(([uid]) => uid) : []
          let n = 0
          for (const uid of all) {
            const r = await rest(botId, `/guilds/${guildId}/members/${uid}`, { method: 'PATCH', body: { channel_id: to }, reason: `bringall par ${modName}` })
            if (r && r.ok) n++
          }
          await reply(botId, m.channelId, `✅ ${n} membre(s) rassemblé(s) dans <#${to}>.`)
          break
        }

        case 'giveaway': {
          const ms = parseDuration(rest0[0] || '')
          if (ms === null || ms < 10_000 || ms > 2_592_000_000) {
            await reply(botId, m.channelId, 'Usage : `giveaway <durée> [nb gagnants] <lot>`, ex. `giveaway 1h 2 Nitro` (durée 10s à 30j)')
            break
          }
          let winners = 1
          let prizeFrom = 1
          if (/^\d{1,2}$/.test(rest0[1] || '')) {
            winners = Math.max(1, Math.min(20, Number(rest0[1])))
            prizeFrom = 2
          }
          const prize = rest0.slice(prizeFrom).join(' ').trim() || 'un lot'
          const endsAt = Date.now() + ms
          const human = rest0[0]
          const post = await rest(botId, `/channels/${m.channelId}/messages`, {
            method: 'POST',
            body: { content: `🎉 **GIVEAWAY** 🎉\nLot : **${prize}**\nRéagis avec ${GIVEAWAY_EMOJI} pour participer !\nGagnant(s) : **${winners}** · Fin dans **${human}**`, allowed_mentions: { parse: [] } }
          })
          if (!post || !post.ok) {
            await reply(botId, m.channelId, '❌ Impossible de lancer le giveaway.')
            break
          }
          const msg = (await post.json()) as { id: string }
          await rest(botId, `/channels/${m.channelId}/messages/${msg.id}/reactions/${encodeURIComponent(GIVEAWAY_EMOJI)}/@me`, { method: 'PUT' })
          const g: SvmGiveaway = { id: msg.id, guildId, channelId: m.channelId, prize, winners, at: endsAt, ended: false }
          const b = botOf(botId)
          b.giveaways = b.giveaways ?? []
          b.giveaways.push(g)
          persist()
          scheduleGiveaway(botId, g)
          break
        }

        case 'endgiveaway': {
          const id = (rest0[0] || '').replace(/\D/g, '')
          const b = botOf(botId)
          const g = (b.giveaways ?? []).find((x) => x.id === id && x.guildId === guildId && !x.ended)
          if (!g) {
            await reply(botId, m.channelId, 'Giveaway introuvable (donne l’ID du message du giveaway en cours).')
            break
          }
          // ended by hand: due now, so a retry does not wait for the planned end
          g.at = Math.min(g.at, Date.now())
          delete g.retryAt
          const outcome = await endGiveaway(botId, g)
          const answer = {
            drawn: '',
            off: '',
            closed: '⚠️ Giveaway clos sans tirage : message ou salon inaccessible.',
            retry: '⏳ Impossible de lire les participants pour le moment : nouvel essai automatique.',
            unsaved: '⏳ Enregistrement impossible : tirage reporté, nouvel essai automatique.',
            busy: '⏳ Le tirage est déjà en cours.'
          }[outcome]
          if (answer) await reply(botId, m.channelId, answer)
          break
        }

        case 'reroll': {
          const id = (rest0[0] || '').replace(/\D/g, '')
          const b = botOf(botId)
          const list = (b.giveaways ?? []).filter((x) => x.guildId === guildId && x.ended)
          const g = id ? list.find((x) => x.id === id) : list.sort((a, c) => c.at - a.at)[0]
          if (!g) {
            await reply(botId, m.channelId, 'Aucun giveaway terminé à rejouer.')
            break
          }
          if (g.announce) {
            const why = g.announce.posted
              ? '⏳ L’annonce du dernier tirage est publiée, mais le message d’origine n’est pas encore modifié, réessaie ensuite.'
              : '⏳ L’annonce du dernier tirage n’est pas encore partie, réessaie ensuite.'
            await reply(botId, m.channelId, why)
            break
          }
          const entrants = await giveawayEntrants(botId, g).catch(() => null)
          if (!entrants) {
            await reply(botId, m.channelId, '❌ Impossible de lire les participants, rien n’a été tiré. Réessaie plus tard.')
            break
          }
          // another reroll got there first while reading
          if (g.announce) break
          g.wonBy = pickWinners(entrants, Math.max(1, g.winners))
          g.round = (g.round ?? 0) + 1
          g.announce = {}
          if (!persist()) {
            delete g.announce
            await reply(botId, m.channelId, '❌ Enregistrement impossible, rien n’a été annoncé.')
            break
          }
          await announceGiveaway(botId, g)
          break
        }

        case 'calc': {
          const r = safeCalc(argStr)
          if (r === null) await reply(botId, m.channelId, '❌ Calcul invalide. Exemple : `calc (3 + 4) * 2`')
          else await reply(botId, m.channelId, `🧮 \`${argStr}\` = **${r}**`)
          break
        }

        case 'choose': {
          const opts = argStr
            .split(/,,|,/)
            .map((s) => s.trim())
            .filter(Boolean)
          if (opts.length < 2) await reply(botId, m.channelId, 'Donne au moins deux options : `choose pizza, pâtes, sushi`')
          else await reply(botId, m.channelId, `🎲 Je choisis : **${opts[Math.floor(Math.random() * opts.length)]}**`)
          break
        }

        case 'loading': {
          const ms = parseDuration(rest0[0] || '')
          const text = rest0.slice(1).join(' ') || 'Chargement'
          if (ms === null || ms < 1000 || ms > 600_000) {
            await reply(botId, m.channelId, 'Durée invalide (1s à 10m). Exemple : `loading 10s Patiente`')
            break
          }
          const steps = 10
          const bar = (k: number): string => '█'.repeat(k) + '░'.repeat(steps - k)
          const post = await rest(botId, `/channels/${m.channelId}/messages`, {
            method: 'POST',
            body: { content: `${text}\n\`${bar(0)}\` 0%`, allowed_mentions: { parse: [] } }
          })
          if (!post || !post.ok) break
          const msg = (await post.json()) as { id: string }
          for (let k = 1; k <= steps; k++) {
            later(
              () => {
                void rest(botId, `/channels/${m.channelId}/messages/${msg.id}`, {
                  method: 'PATCH',
                  body: { content: `${text}\n\`${bar(k)}\` ${k * 10}%${k === steps ? ' ✅' : ''}` }
                }).catch(() => {})
              },
              Math.round((ms * k) / steps)
            )
          }
          break
        }

        case 'sync': {
          const target = (rest0[0] || '').toLowerCase()
          if (!target) {
            await reply(botId, m.channelId, 'Usage : `sync <salon/catégorie/all>`')
            break
          }
          const chRes = await rest(botId, `/guilds/${guildId}/channels`)
          if (!chRes || !chRes.ok) break
          const channels = (await chRes.json()) as { id: string; name: string; type: number; parent_id: string | null; permission_overwrites?: unknown[] }[]
          const byId = new Map(channels.map((c) => [c.id, c]))
          const syncOne = async (ch: { id: string; parent_id: string | null }): Promise<boolean> => {
            if (!ch.parent_id) return false
            const parent = byId.get(ch.parent_id)
            if (!parent) return false
            const r = await rest(botId, `/channels/${ch.id}`, { method: 'PATCH', body: { permission_overwrites: parent.permission_overwrites ?? [] }, reason: `sync par ${modName}` })
            return !!(r && r.ok)
          }
          let count = 0
          if (target === 'all') {
            for (const ch of channels) if (await syncOne(ch)) count++
          } else {
            const mm = /<#(\d+)>/.exec(rest0[0]) ?? (/^\d{15,25}$/.test(rest0[0]) ? [rest0[0], rest0[0]] : null)
            const tid = mm ? mm[1] : null
            const found = tid ? byId.get(tid) : channels.find((c) => c.name.toLowerCase() === target)
            if (!found) {
              await reply(botId, m.channelId, 'Salon ou catégorie introuvable.')
              break
            }
            if (found.type === 4) {
              for (const ch of channels) if (ch.parent_id === found.id && (await syncOne(ch))) count++
            } else if (await syncOne(found)) count++
          }
          await reply(botId, m.channelId, `✅ ${count} salon(s) synchronisé(s) avec leur catégorie.`)
          break
        }

        case 'renew': {
          const t = rest0[0]
          const mm = t ? (/<#(\d+)>/.exec(t) ?? (/^\d{15,25}$/.test(t) ? [t, t] : null)) : null
          const chId = mm ? mm[1] : m.channelId
          const cur = await rest(botId, `/channels/${chId}`)
          if (!cur || !cur.ok) {
            await reply(botId, m.channelId, 'Salon introuvable.')
            break
          }
          const ch = (await cur.json()) as {
            name: string
            type: number
            topic?: string | null
            parent_id?: string | null
            position?: number
            nsfw?: boolean
            rate_limit_per_user?: number
            permission_overwrites?: unknown[]
          }
          const created = await rest(botId, `/guilds/${guildId}/channels`, {
            method: 'POST',
            reason: `renew par ${modName}`,
            body: {
              name: ch.name,
              type: ch.type,
              topic: ch.topic ?? undefined,
              parent_id: ch.parent_id ?? undefined,
              position: ch.position,
              nsfw: ch.nsfw,
              rate_limit_per_user: ch.rate_limit_per_user,
              permission_overwrites: ch.permission_overwrites ?? []
            }
          })
          if (!created || !created.ok) {
            await reply(botId, m.channelId, '❌ Échec de la recréation du salon.')
            break
          }
          const nw = (await created.json()) as { id: string }
          await rest(botId, `/channels/${chId}`, { method: 'DELETE', reason: `renew par ${modName}` })
          await reply(botId, nw.id, `✅ Salon recréé par ${modName}.`)
          break
        }

        case 'wiki':
        case 'wikisearch': {
          const q = argStr.trim()
          if (!q) {
            await reply(botId, m.channelId, 'Donne un mot-clé : `wiki tour Eiffel`')
            break
          }
          try {
            if (cmd === 'wikisearch') {
              const sr = await fetch(`https://fr.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=5`, {
                headers: { 'User-Agent': 'Darling/1.0', Accept: 'application/json' }
              })
              if (!sr.ok) throw new Error('http')
              const sj = (await sr.json()) as { pages?: { title: string; description?: string }[] }
              const list = (sj.pages ?? []).map((p) => `• ${p.title}${p.description ? ` · ${p.description}` : ''}`).join('\n')
              await reply(botId, m.channelId, list ? `🔎 Résultats Wikipédia :\n${list}` : 'Aucun résultat.')
            } else {
              const r = await fetch(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, '_'))}`, {
                headers: { 'User-Agent': 'Darling/1.0', Accept: 'application/json' }
              })
              if (!r.ok) {
                await reply(botId, m.channelId, `Aucun article trouvé pour « ${q} ». Essaie \`wiki search ${q}\`.`)
              } else {
                const j = (await r.json()) as { title?: string; extract?: string; content_urls?: { desktop?: { page?: string } } }
                const url = j.content_urls?.desktop?.page ? `\n${j.content_urls.desktop.page}` : ''
                await reply(botId, m.channelId, `📖 **${j.title ?? q}**\n${(j.extract ?? '').slice(0, 1500)}${url}`)
              }
            }
          } catch {
            await reply(botId, m.channelId, '❌ Wikipédia indisponible pour le moment.')
          }
          break
        }

        default:
          // unknown command: stay silent (another module or the prefix may differ)
          recognized = false
          break
      }
    } catch (e) {
      log('error', `${cmd} : ${(e as Error).message}`, guildName, guildId)
    }
    // autodelete: remove the invoking command message for recognized commands.
    if (recognized && cfg.autodeleteCmdSec !== undefined) {
      const delMs = Math.max(0, cfg.autodeleteCmdSec) * 1000
      const del = (): void => void rest(botId, `/channels/${m.channelId}/messages/${m.id}`, { method: 'DELETE', reason: 'autodelete' }).catch(() => {})
      if (delMs === 0) del()
      else later(del, delMs)
    }
  }

  // ---- gateway wiring --------------------------------------------------------
  const acquire = (botId: string): void => {
    const token = revealBot(botId)
    if (!token) return
    if (!linkByBot.has(botId)) linkByBot.set(botId, { link: 'connecting', detail: null })
    connected.add(botId)
    const safe = (p: Promise<void>): void => void p.catch((e) => log('error', `événement : ${(e as Error).message}`))
    botHub.acquire(botId, 'servermod', token, INTENTS, {
      onReady: (self) => {
        log('ok', `bot connecté : ${self.username}`)
        applyControl(botId)
      },
      onGuilds: (guilds) => {
        guildsByBot.set(botId, guilds)
        emit()
      },
      onMessage: (msg) => safe(handleMessage(botId, msg)),
      onMessageDelete: (del) => safe(handleMessageDelete(botId, del)),
      onMessageUpdate: (upd) => safe(handleMessageUpdate(botId, upd)),
      onVoiceState: (vs) => safe(handleVoiceState(botId, vs)),
      onMemberUpdate: (mu) => safe(handleMemberUpdate(botId, mu)),
      onMemberAdd: (mem) => safe(handleMemberAdd(botId, mem)),
      onMemberRemove: (mem) => safe(handleMemberRemove(botId, mem)),
      onInteraction: (i) => safe(handleInteraction(botId, i)),
      onAuditLog: (entry) => safe(handleAudit(botId, entry)),
      onStatus: (link, detail) => {
        linkByBot.set(botId, { link: bhLink(link), detail: detail ?? null })
        if (detail === 'intents-privilegies-desactives') log('error', 'Active les intents « Message Content » et « Server Members » dans le portail développeur Discord', null)
        emit()
      }
    })
  }

  const armScheduled = (botId: string): void => {
    for (const rem of store.bots[botId]?.reminders ?? []) scheduleReminder(botId, rem)
    for (const g of store.bots[botId]?.giveaways ?? []) scheduleGiveaway(botId, g)
    for (const x of store.bots[botId]?.expiries ?? []) armExpiry(botId, x)
  }
  /** Stops the timers only: everything stays saved and is re-armed later. What fell
   *  due meanwhile then runs at once, as after a restart. */
  const disarmScheduled = (botId: string): void => {
    for (const rem of store.bots[botId]?.reminders ?? []) {
      clearTimeout(reminderTimers.get(rem.id))
      reminderTimers.delete(rem.id)
    }
    for (const g of store.bots[botId]?.giveaways ?? []) {
      clearTimeout(giveawayTimers.get(g.id))
      giveawayTimers.delete(g.id)
    }
    for (const x of store.bots[botId]?.expiries ?? []) disarmExpiry(botId, x.path)
  }

  const startAll = (): void => {
    for (const b of listBots()) {
      if (!botEnabled(b.id)) continue
      acquire(b.id)
      armScheduled(b.id)
    }
  }
  const stopAll = (): void => {
    for (const botId of connected) botHub.release(botId, 'servermod')
    connected.clear()
    linkByBot.clear()
    for (const tmr of presenceTimers.values()) clearInterval(tmr)
    presenceTimers.clear()
    for (const tmr of reminderTimers.values()) clearTimeout(tmr)
    reminderTimers.clear()
    for (const tmr of giveawayTimers.values()) clearTimeout(tmr)
    giveawayTimers.clear()
    for (const tmr of expiryTimers.values()) clearTimeout(tmr)
    expiryTimers.clear()
    for (const tmr of oneShots) clearTimeout(tmr)
    oneShots.clear()
  }

  const startRunning = (): void => {
    store.running = true
    persist()
    startAll()
    log('info', 'modération démarrée')
    emit()
  }
  const stopRunning = (): void => {
    store.running = false
    persist()
    stopAll()
    log('info', 'modération arrêtée')
    emit()
  }

  /** One switch, shared by the Bot Hub and this module's page. */
  const setBotOn = (id: string, enabled: boolean): void => {
    // Starting a stopped module for one bot must not wake the others.
    if (enabled && !store.running) for (const b of listBots()) if (b.id !== id) botOf(b.id).enabled = false
    botOf(id).enabled = enabled
    if (enabled) store.running = true
    persist()
    if (enabled) {
      acquire(id)
      armScheduled(id)
    } else {
      disarmScheduled(id)
      if (connected.has(id)) {
        botHub.release(id, 'servermod')
        connected.delete(id)
        linkByBot.delete(id)
      }
    }
    log(enabled ? 'ok' : 'info', `Gestion ${enabled ? 'activée' : 'désactivée'} pour ce bot`)
    emit()
  }

  botRegistry.register({
    id: 'servermod',
    get: () => {
      const links = Array.from(linkByBot.values(), (v) => v.link)
      const link = !store.running ? 'offline' : links.includes('live') || !links.includes('connecting') ? 'live' : 'connecting'
      return { enabled: store.running, link }
    },
    setEnabled: (on) => (on ? startRunning() : stopRunning()),
    of: (botId) => {
      const unreadable = store.running && botEnabled(botId) && !connected.has(botId) && !revealBot(botId)
      const link = connected.has(botId) ? botHub.statusOf(botId) : null
      return botModule('servermod', {
        // A bot that is not connected is not running, whatever the settings say.
        running: unreadable || (store.running && connected.has(botId)),
        switches: { [botId]: botEnabled(botId) },
        botId,
        configured: true,
        missing: Object.keys(store.bots[botId]?.guilds ?? {}).length ? null : 'bh.need.servermod',
        error: unreadable ? 'bh.err.token' : null,
        link: link?.link ?? 'live',
        detail: link?.detail
      })
    },
    setBot: setBotOn
  })

  // A bot added elsewhere while Gestion runs is not connected: it stays off, on the
  // card and after a restart alike, until it is switched on.
  const offAdded = onBotAdded((id) => {
    if (!store.running) return
    botOf(id).enabled = false
    persist()
  })

  const offRemoved = onBotRemoved((id) => {
    disarmScheduled(id)
    if (connected.delete(id)) botHub.release(id, 'servermod')
    linkByBot.delete(id)
  })

  // ---- IPC -------------------------------------------------------------------
  ipcMain.handle(SVM.getState, () => state())

  ipcMain.handle(SVM.setBot, (_e, botId: string) => {
    if (listBots().some((b) => b.id === String(botId))) currentBotId = String(botId)
    return state()
  })

  ipcMain.handle(SVM.addBot, async (_e, label: string, token: string): Promise<SvmResult> => {
    const r = await addBotValidated(String(label ?? ''), String(token ?? ''))
    if (r.ok && r.bot) {
      currentBotId = r.bot.id
      // Added from Gestion's own page: it starts, as it always did.
      if (store.running) {
        botOf(r.bot.id).enabled = true
        persist()
        acquire(r.bot.id)
      }
      log('ok', `bot ajouté : ${r.bot.botName ?? r.bot.label}`)
      emit()
      return { ok: true, bot: publicBot(r.bot) }
    }
    return { ok: false, error: r.error }
  })

  ipcMain.handle(SVM.removeBot, (_e, botId: string) => {
    const id = String(botId)
    vaultRemoveBot(id) // first: if the vault refuses, nothing else changes
    if (connected.has(id)) {
      botHub.release(id, 'servermod')
      connected.delete(id)
    }
    linkByBot.delete(id)
    guildsByBot.delete(id)
    disarmScheduled(id)
    delete store.bots[id]
    persist()
    if (currentBotId === id) currentBotId = listBots()[0]?.id ?? null
    emit()
    return state()
  })

  ipcMain.handle(SVM.setGuildConfig, (_e, botId: string, guildId: string, patch: Partial<SvmGuildConfig>) => {
    const b = botOf(String(botId))
    const base = b.guilds[String(guildId)] ?? SVM_DEFAULT_CONFIG(String(guildId))
    b.guilds[String(guildId)] = { ...base, ...patch, guildId: String(guildId) }
    persist()
    emit()
    return state()
  })

  ipcMain.handle(SVM.setBotEnabled, (_e, botId: string, enabled: boolean) => {
    const id = String(botId)
    if (!listBots().some((b) => b.id === id)) return state()
    setBotOn(id, !!enabled)
    return state()
  })

  ipcMain.handle(SVM.listRoles, async (_e, botId: string, guildId: string): Promise<SvmOption[]> => {
    await ensureGuildMeta(String(botId), String(guildId))
    const roles = rolesByGuild.get(`${botId}:${guildId}`)
    if (!roles) return []
    return Array.from(roles.values())
      .filter((r) => r.id !== String(guildId))
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name }))
  })

  ipcMain.handle(SVM.listChannels, async (_e, botId: string, guildId: string): Promise<SvmOption[]> => {
    const r = await rest(String(botId), `/guilds/${guildId}/channels`)
    if (!r || !r.ok) return []
    const chans = (await r.json()) as { id: string; name: string; type: number }[]
    return chans.filter((c) => c.type === 0 || c.type === 5).map((c) => ({ id: c.id, name: c.name }))
  })

  ipcMain.handle(SVM.getSanctions, (_e, botId: string, guildId: string, userId: string): SvmSanction[] => sanctionsOf(String(botId), String(guildId), String(userId)))

  // Run any command from the dashboard console: synthesize a trusted message and
  // feed it through the very same handler Discord messages use, so every command
  // behaves identically whether typed in chat or launched from the app (or phone).
  const runConsoleCommand = async (botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult> => {
    const bid = String(botId)
    const gid = String(guildId)
    const cid = String(channelId)
    const raw = String(text ?? '').trim()
    if (!raw) return { ok: false, error: 'commande vide' }
    if (!store.running) return { ok: false, error: 'La Gestion est arrêtée.' }
    if (botEnabled(bid) === false) return { ok: false, error: 'Ce bot est désactivé.' }
    if (!(guildsByBot.get(bid) ?? []).some((g) => g.id === gid)) return { ok: false, error: 'Serveur introuvable pour ce bot.' }
    if (!cid) return { ok: false, error: 'Aucun salon choisi.' }
    const cfg = cfgOf(bid, gid)
    await ensureGuildMeta(bid, gid)
    const content = raw.startsWith(cfg.prefix) ? raw : cfg.prefix + raw
    const id = `console-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const mentionIds = Array.from(content.matchAll(/<@!?(\d{15,25})>/g)).map((x) => x[1])
    const authorId = ownerByGuild.get(`${bid}:${gid}`) ?? botHub.selfOf(bid)?.id ?? 'console'
    const msg: BotMessage = {
      id,
      guildId: gid,
      channelId: cid,
      authorId,
      authorBot: false,
      authorName: 'Dashboard',
      content,
      memberRoleIds: cfg.modRoleIds,
      mentionIds,
      mentionEveryone: false,
      referenceMessageId: null,
      attachments: 0
    }
    consoleIds.add(id)
    try {
      await handleMessage(bid, msg)
      log('ok', `console : ${raw.slice(0, 120)}`, guildNameOf(bid, gid), gid)
      return { ok: true }
    } catch (e) {
      const em = e instanceof Error ? e.message : String(e)
      log('error', `console « ${raw.slice(0, 80)} » a échoué : ${em}`, guildNameOf(bid, gid), gid)
      return { ok: false, error: em }
    } finally {
      consoleIds.delete(id)
      msgCache.delete(id)
    }
  }
  ipcMain.handle(SVM.runCommand, (_e, botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult> => runConsoleCommand(botId, guildId, channelId, text))

  ipcMain.handle(SVM.start, () => {
    startRunning()
    return state()
  })
  ipcMain.handle(SVM.stop, () => {
    stopRunning()
    return state()
  })
  ipcMain.handle(SVM.clearLogs, () => {
    logs = []
    emit()
    return state()
  })

  // ---- Phone Link bridge: managed servers + main per-server settings --------
  const hasGuild = (botId: string, guildId: string): boolean =>
    (guildsByBot.get(botId) ?? []).some((g) => g.id === guildId)
  // Rebuild just the editable fields of a focused server from config (no network).
  const svmFields = (botId: string, guildId: string): ServermodLinkFields => {
    const rec = cfgOf(botId, guildId) as unknown as Record<string, unknown>
    const str = (k: string): string | null => (typeof rec[k] === 'string' ? (rec[k] as string) : null)
    const arr = (k: string): string[] => (Array.isArray(rec[k]) ? (rec[k] as string[]) : [])
    return {
      channelSel: Object.fromEntries(LINK_SVM_CHANNELS.map((k) => [k, str(k)])) as Record<LinkSvmChannel, string | null>,
      voiceSel: Object.fromEntries(LINK_SVM_VOICE.map((k) => [k, str(k)])) as Record<LinkSvmVoice, string | null>,
      channelLists: Object.fromEntries(LINK_SVM_CHANNEL_LISTS.map((k) => [k, arr(k)])) as Record<LinkSvmChannelList, string[]>,
      roleSel: Object.fromEntries(LINK_SVM_ROLES.map((k) => [k, str(k)])) as Record<LinkSvmRole, string | null>,
      roleLists: Object.fromEntries(LINK_SVM_ROLE_LISTS.map((k) => [k, arr(k)])) as Record<LinkSvmRoleList, string[]>,
      texts: Object.fromEntries(LINK_SVM_TEXTS.map((k) => [k, str(k) ?? ''])) as Record<LinkSvmText, string>,
      badwords: [...cfgOf(botId, guildId).badwords]
    }
  }
  const isCh = (key: string): boolean =>
    (LINK_SVM_CHANNELS as readonly string[]).includes(key) || (LINK_SVM_VOICE as readonly string[]).includes(key)
  servermodBridge = {
    list: (): LinkSvmBot[] =>
      listBots().map((b) => ({
        botId: b.id,
        label: b.label,
        guilds: (guildsByBot.get(b.id) ?? []).map((g) => {
          const c = cfgOf(b.id, g.id)
          const rec = c as unknown as Record<string, unknown>
          const toggles = Object.fromEntries(
            LINK_SVM_TOGGLES.map((k) => [k, !!rec[k]])
          ) as Record<LinkSvmToggle, boolean>
          const numbers = Object.fromEntries(
            LINK_SVM_NUMBERS.map((k) => [k, Number(rec[k]) || 0])
          ) as Record<LinkSvmNumber, number>
          return {
            guildId: g.id,
            name: g.name,
            enabled: c.enabled,
            toggles,
            numbers,
            antilinkMode: c.antilinkMode,
            prefix: c.prefix
          }
        })
      })),
    setToggle: (botId: string, guildId: string, key: string, on: boolean): boolean => {
      if (!(LINK_SVM_TOGGLES as readonly string[]).includes(key)) return false
      if (!hasGuild(botId, guildId)) return false
      patchCfg(botId, guildId, { [key]: on } as Partial<SvmGuildConfig>)
      return true
    },
    setNumber: (botId: string, guildId: string, key: string, value: number): boolean => {
      if (!(LINK_SVM_NUMBERS as readonly string[]).includes(key)) return false
      if (!hasGuild(botId, guildId)) return false
      if (typeof value !== 'number' || !Number.isFinite(value)) return false
      const r = LINK_SVM_NUMBER_RANGE[key as LinkSvmNumber]
      const v = Math.min(r.max, Math.max(r.min, Math.round(value)))
      patchCfg(botId, guildId, { [key]: v } as Partial<SvmGuildConfig>)
      return true
    },
    setMode: (botId: string, guildId: string, value: string): boolean => {
      if (value !== 'invite' && value !== 'all') return false
      if (!hasGuild(botId, guildId)) return false
      patchCfg(botId, guildId, { antilinkMode: value })
      return true
    },
    setPrefix: (botId: string, guildId: string, value: string): boolean => {
      if (!hasGuild(botId, guildId)) return false
      const v = (value ?? '').trim()
      if (!v || v.length > LINK_SVM_PREFIX_MAX) return false
      patchCfg(botId, guildId, { prefix: v })
      return true
    },
    detail: async (botId: string, guildId: string): Promise<LinkSvmDetail | null> => {
      if (!hasGuild(botId, guildId)) return null
      let channels: LinkSvmOption[] = []
      let voiceChannels: LinkSvmOption[] = []
      const r = await rest(botId, `/guilds/${guildId}/channels`)
      if (r && r.ok) {
        const chans = (await r.json()) as { id: string; name: string; type: number }[]
        channels = chans.filter((c) => c.type === 0 || c.type === 5).map((c) => ({ id: c.id, name: c.name }))
        voiceChannels = chans.filter((c) => c.type === 2 || c.type === 13).map((c) => ({ id: c.id, name: c.name }))
      }
      await ensureGuildMeta(botId, guildId)
      const rolesMap = rolesByGuild.get(`${botId}:${guildId}`)
      const roles: LinkSvmOption[] = rolesMap
        ? Array.from(rolesMap.values())
            .filter((x) => x.id !== guildId)
            .sort((a, b) => b.position - a.position)
            .map((x) => ({ id: x.id, name: x.name }))
        : []
      return { botId, guildId, channels, voiceChannels, roles, ...svmFields(botId, guildId) }
    },
    fields: (botId: string, guildId: string): ServermodLinkFields | null =>
      hasGuild(botId, guildId) ? svmFields(botId, guildId) : null,
    setChannel: (botId: string, guildId: string, key: string, value: string | null): boolean => {
      if (!hasGuild(botId, guildId) || !isCh(key)) return false
      if (value !== null && typeof value !== 'string') return false
      patchCfg(botId, guildId, { [key]: value } as Partial<SvmGuildConfig>)
      return true
    },
    setChannelList: (botId: string, guildId: string, key: string, channelId: string, on: boolean): boolean => {
      if (!hasGuild(botId, guildId) || !(LINK_SVM_CHANNEL_LISTS as readonly string[]).includes(key)) return false
      if (typeof channelId !== 'string' || !channelId) return false
      const cur = ((cfgOf(botId, guildId) as unknown as Record<string, unknown>)[key] as string[] | undefined) ?? []
      const next = on ? [...new Set([...cur, channelId])] : cur.filter((x) => x !== channelId)
      patchCfg(botId, guildId, { [key]: next } as Partial<SvmGuildConfig>)
      return true
    },
    setRole: (botId: string, guildId: string, key: string, value: string | null): boolean => {
      if (!hasGuild(botId, guildId) || !(LINK_SVM_ROLES as readonly string[]).includes(key)) return false
      if (value !== null && typeof value !== 'string') return false
      patchCfg(botId, guildId, { [key]: value } as Partial<SvmGuildConfig>)
      return true
    },
    setRoleList: (botId: string, guildId: string, key: string, roleId: string, on: boolean): boolean => {
      if (!hasGuild(botId, guildId) || !(LINK_SVM_ROLE_LISTS as readonly string[]).includes(key)) return false
      if (typeof roleId !== 'string' || !roleId) return false
      const cur = ((cfgOf(botId, guildId) as unknown as Record<string, unknown>)[key] as string[] | undefined) ?? []
      const next = on ? [...new Set([...cur, roleId])] : cur.filter((x) => x !== roleId)
      patchCfg(botId, guildId, { [key]: next } as Partial<SvmGuildConfig>)
      return true
    },
    setBadwords: (botId: string, guildId: string, words: string[]): boolean => {
      if (!hasGuild(botId, guildId) || !Array.isArray(words)) return false
      const clean = [
        ...new Set(words.map((w) => String(w).trim()).filter((w) => w && w.length <= LINK_SVM_BADWORD_MAX))
      ].slice(0, LINK_SVM_BADWORDS_MAX)
      patchCfg(botId, guildId, { badwords: clean })
      return true
    },
    setText: (botId: string, guildId: string, key: string, value: string): boolean => {
      if (!hasGuild(botId, guildId) || !(LINK_SVM_TEXTS as readonly string[]).includes(key)) return false
      const v = String(value ?? '').slice(0, LINK_SVM_TEXT_MAX)
      patchCfg(botId, guildId, { [key]: v || null } as Partial<SvmGuildConfig>)
      return true
    },
    runCommand: (botId: string, guildId: string, channelId: string, text: string): Promise<SvmResult> =>
      runConsoleCommand(botId, guildId, channelId, text)
  }

  // Resume if it was running last session.
  if (store.running) startAll()

  return () => {
    stopAll()
    servermodBridge = null
    botRegistry.unregister('servermod')
    offRemoved()
    offAdded()
    ipcMain.removeHandler(SVM.getState)
    ipcMain.removeHandler(SVM.setBot)
    ipcMain.removeHandler(SVM.addBot)
    ipcMain.removeHandler(SVM.removeBot)
    ipcMain.removeHandler(SVM.setGuildConfig)
    ipcMain.removeHandler(SVM.setBotEnabled)
    ipcMain.removeHandler(SVM.listRoles)
    ipcMain.removeHandler(SVM.listChannels)
    ipcMain.removeHandler(SVM.getSanctions)
    ipcMain.removeHandler(SVM.runCommand)
    ipcMain.removeHandler(SVM.start)
    ipcMain.removeHandler(SVM.stop)
    ipcMain.removeHandler(SVM.clearLogs)
  }
}
