// Runtime + IPC for the PC <-> phone link (the HOST side).
//
// When the module is on and a pairing exists, it holds ONE streaming
// subscription to the relay for commands from the phone, applies each to the
// existing toggles, publishes an ack, and publishes a fresh state whenever the
// state changes or the phone pings. No bot and no token are involved in the
// transport: it is a bot-free pub/sub relay, end-to-end encrypted.

import { randomUUID } from 'node:crypto'
import { BrowserWindow, ipcMain } from 'electron'
import {
  LINK,
  LINK_ACK_KEEP,
  LINK_PART_BYTES,
  LINK_PROTOCOL_VERSION,
  LINK_STATE_MIN_EDIT_MS,
  linkTopics,
  type LinkAck,
  type LinkCommand,
  type LinkEnvelope,
  type LinkMessage,
  type LinkSbSettings,
  type LinkSnapshot,
  type LinkSvmDetail,
  type LinkUiState
} from '@shared/link'
import { botHub } from '../../bots/hub'
import { listBots, revealBot } from '../../bots/vault'
import { readSettings } from '../../store'
import { open, seal } from './crypto'
import {
  buildFeatures,
  buildSbFeatures,
  buildSbSettings,
  buildSvm,
  buildTw,
  buildSched,
  schedSave,
  schedToggle,
  schedRemove,
  schedRunNow,
  buildAb,
  abInterval,
  abToggle,
  abRunNow,
  abRemove,
  onFeatureChange,
  onSbFeatureChange,
  setFeature,
  setSbFeature,
  setSbSetting,
  setSbListItem,
  setSvmBadwords,
  setSvmChannel,
  setSvmChannelList,
  setSvmMode,
  setSvmNumber,
  setSvmPrefix,
  setSvmRole,
  setSvmRoleList,
  setSvmText,
  svmRunCommand,
  setSvmToggle,
  setTwKeepOnline,
  setTwPresence,
  setTwUsername,
  svmDetail,
  svmFields
} from './snapshot'
import {
  acceptRemoteSeq,
  clearPairing,
  encryptionAvailable,
  getEnabled,
  getKeptBots,
  getPairing,
  isPaired,
  nextOutSeq,
  setBotKept,
  setEnabled as storeSetEnabled
} from './store'
import { beginPair, unpair } from './pairing'
import { recordActivity, recentActivity, clearActivity } from './activity'
import { publish, subscribe, type Subscription } from './transport'

// GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT: intents for a bot kept online by the phone (setBotEnabled), not for the transport.
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15)
/**
 * A separate hub hold, one the remote controls per bot (setBotEnabled). It is
 * independent of the relay listener: a bot the phone turned on stays online
 * even while the phone is away, because the PC is the host. Reference-counted
 * by the hub, so it never fights another consumer that also wants the bot.
 */
const KEEP = 'link-keep'

let running = false
let sub: Subscription | null = null
let transportStatus: 'offline' | 'connecting' | 'live' = 'offline'
let editThrottle: ReturnType<typeof setTimeout> | null = null
let lastEditAt = 0
let pendingState = false
let unsubFeatures: (() => void) | null = null
let unsubSbFeatures: (() => void) | null = null
// The one server the phone has focused, and its cached detail (pick lists +
// selections). Only this rides in the snapshot, so steady state stays small.
let svmFocus: { botId: string; guildId: string } | null = null
let svmDetailCache: LinkSvmDetail | null = null
// The one selfbot module+account whose settings the phone has focused.
let sbFocus: { id: string; accountId: string } | null = null
let sbSettingsCache: LinkSbSettings | null = null
const acks: LinkAck[] = []
// chunk reassembly for phone -> host: mid -> { parts, got, at }
const chunks = new Map<string, { parts: number; got: Map<number, string>; at: number }>()
// hard caps so a forged (but authenticated) frame cannot grow memory without bound.
// 24 x 2200 = ~52 KB plaintext, enough for a focused module's long list setting
// (each part still fits one small relay message once encrypted + base64).
const CHUNK_MAX_PARTS = 24
const CHUNK_TTL_MS = 30_000

function sweepChunks(now: number): void {
  for (const [mid, agg] of chunks) if (now - agg.at > CHUNK_TTL_MS) chunks.delete(mid)
}

function uiState(): LinkUiState {
  const p = getPairing()
  return {
    enabled: getEnabled(),
    paired: isPaired(),
    encryptionAvailable: encryptionAvailable(),
    relay: p?.relay ?? null,
    link: running ? transportStatus : 'offline'
  }
}

/** Put (or lift) a keep-online hold on one bot, using its vault token. */
function applyKeep(botId: string, on: boolean): boolean {
  if (on) {
    const token = revealBot(botId)
    if (!token) return false
    botHub.acquire(botId, KEEP, token, INTENTS, { onStatus: () => publishState() })
  } else {
    botHub.release(botId, KEEP)
  }
  return true
}

/** Re-place every persisted keep-online hold (at boot, independent of pairing). */
function applyKeptBots(): void {
  for (const id of getKeptBots()) applyKeep(id, true)
}

/** Lift every keep-online hold without forgetting the choice (module teardown). */
function releaseKeptBots(): void {
  for (const id of getKeptBots()) botHub.release(id, KEEP)
}

function buildSnapshot(): LinkSnapshot {
  const kept = new Set(getKeptBots())
  const bots = listBots().map((b) => {
    const st = botHub.statusOf(b.id)
    // `enabled` is the phone's keep-online choice (what a toggle binds to);
    // `link` carries the live state (live / connecting / offline) separately.
    return { id: b.id, label: b.label, link: st.link, guildCount: botHub.guildCount(b.id), enabled: kept.has(b.id) }
  })
  const tw = buildTw()
  const sched = buildSched()
  const features = buildFeatures()
  const sbFeatures = buildSbFeatures()
  // Diff this state against the last one to grow the home activity feed.
  recordActivity(
    bots.map((b) => ({ id: b.id, enabled: b.enabled, link: b.link, label: b.label })),
    features.map((f) => ({ id: f.id, enabled: f.enabled, link: f.link, nameKey: f.nameKey })),
    sbFeatures.map((f) => ({ id: f.id, enabled: f.enabled, link: f.link, nameKey: f.nameKey }))
  )
  return {
    hostOnline: true,
    bots,
    features,
    sbFeatures,
    svm: buildSvm(),
    svmDetail: svmDetailCache ?? undefined,
    twBots: tw.bots,
    twKeepOnline: tw.keepOnline,
    sbSettings: sbSettingsCache ?? undefined,
    recent: recentActivity(),
    sched: sched.jobs,
    schedAccounts: sched.accounts,
    secretSkin: readSettings().secretSkin,
    ab: buildAb()
  }
}

/** After an edit to the focused server, refresh the cached selections (lists stay). */
function refreshSvmCache(botId: string, guildId: string): void {
  if (!svmDetailCache || svmFocus?.botId !== botId || svmFocus?.guildId !== guildId) return
  const f = svmFields(botId, guildId)
  if (f) svmDetailCache = { ...svmDetailCache, ...f }
}

/** Reload the focused selfbot module's settings into the cache (after an edit). */
function refreshSbCache(id: string, accountId: string): void {
  if (!sbFocus || sbFocus.id !== id || sbFocus.accountId !== accountId) return
  const snap = buildSbSettings(id, accountId)
  sbSettingsCache = snap ? { id, accountId, ...snap } : null
}

/** Split a string into parts of at most `maxBytes` UTF-8 bytes, never breaking a code point. */
function splitPlain(s: string, maxBytes: number): string[] {
  const enc = new TextEncoder()
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of s) {
    const n = enc.encode(ch).length
    if (bytes + n > maxBytes && cur) {
      out.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += n
  }
  out.push(cur)
  return out
}

/** Encrypt a LinkMessage and PUBLISH it to the phone, chunking when it is too large for one relay message. */
async function publishToPhone(msg: LinkMessage): Promise<void> {
  const p = getPairing()
  if (!p) return
  const topic = linkTopics(p).toPhone
  const parts = splitPlain(JSON.stringify(msg), LINK_PART_BYTES)
  const mid = parts.length > 1 ? randomUUID() : undefined
  for (let i = 0; i < parts.length; i++) {
    const head = mid
      ? { v: LINK_PROTOCOL_VERSION, from: 'host' as const, seq: nextOutSeq(), mid, part: i, parts: parts.length }
      : { v: LINK_PROTOCOL_VERSION, from: 'host' as const, seq: nextOutSeq() }
    const env = seal(p.key, parts[i], head)
    await publish(p.relay, topic, JSON.stringify(env)).catch(() => {})
  }
}

async function writeState(): Promise<void> {
  if (!getPairing()) return
  await publishToPhone({ t: 'state', snapshot: buildSnapshot(), at: Date.now() })
  lastEditAt = Date.now()
}

/** Publish state, throttled to LINK_STATE_MIN_EDIT_MS so bursts of changes are grouped. */
function publishState(): void {
  if (!running) return
  const wait = LINK_STATE_MIN_EDIT_MS - (Date.now() - lastEditAt)
  if (wait <= 0) {
    void writeState()
    return
  }
  pendingState = true
  if (!editThrottle) {
    editThrottle = setTimeout(() => {
      editThrottle = null
      if (pendingState) {
        pendingState = false
        void writeState()
      }
    }, wait)
  }
}

async function writeAcks(): Promise<void> {
  if (!getPairing()) return
  await publishToPhone({ t: 'acks', items: acks.slice(-LINK_ACK_KEEP), at: Date.now() })
}

async function applyCmd(cmd: LinkCommand): Promise<{ ok: boolean; error?: string }> {
  try {
    if (cmd.kind === 'setFeature' || cmd.kind === 'startSubsystem') {
      await setFeature(cmd.id, cmd.on)
      return { ok: true }
    }
    if (cmd.kind === 'setSbFeature') {
      await setSbFeature(cmd.id, cmd.accountId ?? null, cmd.on)
      return { ok: true }
    }
    if (cmd.kind === 'setSvmToggle') {
      return setSvmToggle(cmd.botId, cmd.guildId, cmd.key, cmd.on)
        ? { ok: true }
        : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmNumber') {
      return setSvmNumber(cmd.botId, cmd.guildId, cmd.key, cmd.value)
        ? { ok: true }
        : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmMode') {
      return setSvmMode(cmd.botId, cmd.guildId, cmd.value)
        ? { ok: true }
        : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmPrefix') {
      return setSvmPrefix(cmd.botId, cmd.guildId, cmd.value)
        ? { ok: true }
        : { ok: false, error: 'bad prefix' }
    }
    if (cmd.kind === 'setSvmFocus') {
      if (!cmd.botId || !cmd.guildId) {
        svmFocus = null
        svmDetailCache = null
        return { ok: true }
      }
      svmFocus = { botId: cmd.botId, guildId: cmd.guildId }
      svmDetailCache = await svmDetail(cmd.botId, cmd.guildId)
      return svmDetailCache ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmChannel') {
      const ok = setSvmChannel(cmd.botId, cmd.guildId, cmd.key, cmd.value)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmChannelList') {
      const ok = setSvmChannelList(cmd.botId, cmd.guildId, cmd.key, cmd.channelId, cmd.on)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmRole') {
      const ok = setSvmRole(cmd.botId, cmd.guildId, cmd.key, cmd.value)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmRoleList') {
      const ok = setSvmRoleList(cmd.botId, cmd.guildId, cmd.key, cmd.roleId, cmd.on)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmBadwords') {
      const ok = setSvmBadwords(cmd.botId, cmd.guildId, cmd.words)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'setSvmText') {
      const ok = setSvmText(cmd.botId, cmd.guildId, cmd.key, cmd.value)
      if (ok) refreshSvmCache(cmd.botId, cmd.guildId)
      return ok ? { ok: true } : { ok: false, error: 'unknown server' }
    }
    if (cmd.kind === 'svmRunCommand') {
      return svmRunCommand(cmd.botId, cmd.guildId, cmd.channelId, cmd.text)
    }
    if (cmd.kind === 'setTwPresence') {
      return setTwPresence(cmd.botId, {
        status: cmd.status,
        activityType: cmd.activityType,
        activityText: cmd.activityText,
        activityUrl: cmd.activityUrl
      })
        ? { ok: true }
        : { ok: false, error: 'unknown bot' }
    }
    if (cmd.kind === 'setTwUsername') {
      return await setTwUsername(cmd.botId, cmd.name)
    }
    if (cmd.kind === 'setTwKeepOnline') {
      setTwKeepOnline(cmd.on)
      return { ok: true }
    }
    if (cmd.kind === 'setSbFocus') {
      if (!cmd.id || !cmd.accountId) {
        sbFocus = null
        sbSettingsCache = null
        return { ok: true }
      }
      sbFocus = { id: cmd.id, accountId: cmd.accountId }
      const snap = buildSbSettings(cmd.id, cmd.accountId)
      sbSettingsCache = snap ? { id: cmd.id, accountId: cmd.accountId, ...snap } : null
      return sbSettingsCache ? { ok: true } : { ok: false, error: 'no settings' }
    }
    if (cmd.kind === 'setSbSetting') {
      const ok = await setSbSetting(cmd.id, cmd.accountId, cmd.key, cmd.value)
      if (ok) refreshSbCache(cmd.id, cmd.accountId)
      return ok ? { ok: true } : { ok: false, error: 'unknown setting' }
    }
    if (cmd.kind === 'setSbListItem') {
      const ok = await setSbListItem(cmd.id, cmd.accountId, cmd.key, cmd.op, cmd.item)
      if (ok) refreshSbCache(cmd.id, cmd.accountId)
      return ok ? { ok: true } : { ok: false, error: 'unknown setting' }
    }
    if (cmd.kind === 'setBotEnabled') {
      if (!listBots().some((b) => b.id === cmd.botId)) return { ok: false, error: 'unknown bot' }
      const was = getKeptBots().includes(cmd.botId)
      if (cmd.on) {
        if (!applyKeep(cmd.botId, true)) return { ok: false, error: 'no token' }
        if (setBotKept(cmd.botId, true)) return { ok: true }
        // not saved: put the bot back as it was, and tell the phone
        applyKeep(cmd.botId, was)
        return { ok: false, error: 'not saved' }
      }
      // saved first: a refusal must not disconnect the bot
      if (!setBotKept(cmd.botId, false)) return { ok: false, error: 'not saved' }
      applyKeep(cmd.botId, false)
      return { ok: true }
    }
    if (cmd.kind === 'schSave') {
      return schedSave(cmd.job) ? { ok: true } : { ok: false, error: 'scheduler offline' }
    }
    if (cmd.kind === 'schToggle') {
      return schedToggle(cmd.id, cmd.on) ? { ok: true } : { ok: false, error: 'scheduler offline' }
    }
    if (cmd.kind === 'schRemove') {
      return schedRemove(cmd.id) ? { ok: true } : { ok: false, error: 'scheduler offline' }
    }
    if (cmd.kind === 'schRunNow') {
      return await schedRunNow(cmd.id)
    }
    if (cmd.kind === 'abInterval') {
      return abInterval(cmd.accountId, cmd.taskId, cmd.minutes) ? { ok: true } : { ok: false, error: 'autobump offline' }
    }
    if (cmd.kind === 'abToggle') {
      return abToggle(cmd.accountId, cmd.taskId, cmd.on) ? { ok: true } : { ok: false, error: 'autobump offline' }
    }
    if (cmd.kind === 'abRunNow') {
      return abRunNow(cmd.accountId, cmd.taskId) ? { ok: true } : { ok: false, error: 'autobump offline' }
    }
    if (cmd.kind === 'abRemove') {
      return abRemove(cmd.accountId, cmd.taskId) ? { ok: true } : { ok: false, error: 'autobump offline' }
    }
    return { ok: false, error: 'unsupported' }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'error' }
  }
}

async function handleMessage(m: LinkMessage): Promise<void> {
  if (m.t === 'cmd') {
    const res = await applyCmd(m.cmd)
    acks.push({ id: m.id, ok: res.ok, error: res.error, at: Date.now() })
    if (acks.length > LINK_ACK_KEEP * 2) acks.splice(0, acks.length - LINK_ACK_KEEP)
    await writeAcks()
    publishState()
  } else if (m.t === 'hello' || m.t === 'ping') {
    // the phone (re)connected or polled: give it fresh state now
    void writeState()
  }
}

/** A raw message seen in the relay channel: decrypt, replay-check, reassemble, route. */
function onRelayContent(content: string): void {
  const p = getPairing()
  if (!p) return
  let env: LinkEnvelope
  try {
    env = JSON.parse(content) as LinkEnvelope
  } catch {
    return
  }
  // Shape + version checks before anything is persisted. The replay counter is
  // NEVER touched until open() proves the sender holds the key: otherwise anyone
  // who can post in the relay channel could send a huge seq with no key, poison
  // the persisted counter, and lock out every real phone command for good.
  if (!env || env.from !== 'remote' || env.v !== LINK_PROTOCOL_VERSION) return
  if (typeof env.seq !== 'number' || !Number.isSafeInteger(env.seq)) return
  let part: string
  try {
    part = open(p.key, env) // verifies key + AAD, which binds seq/mid/part/parts
  } catch {
    return // bad key / tampered / forged
  }
  // Authenticated: only now is it safe to advance the replay guard.
  if (!acceptRemoteSeq(env.seq)) return // stale / replayed
  const now = Date.now()
  if (env.mid && typeof env.part === 'number' && typeof env.parts === 'number') {
    if (env.parts < 1 || env.parts > CHUNK_MAX_PARTS) return
    if (env.part < 0 || env.part >= env.parts) return
    sweepChunks(now)
    let agg = chunks.get(env.mid)
    if (!agg) {
      agg = { parts: env.parts, got: new Map(), at: now }
      chunks.set(env.mid, agg)
    }
    if (agg.parts !== env.parts) return // inconsistent framing for this mid
    agg.at = now
    agg.got.set(env.part, part)
    if (agg.got.size < agg.parts) return
    let full = ''
    for (let i = 0; i < agg.parts; i++) full += agg.got.get(i) ?? ''
    chunks.delete(env.mid)
    part = full
  }
  try {
    void handleMessage(JSON.parse(part) as LinkMessage)
  } catch {
    /* ignore malformed */
  }
}

function startRuntime(): void {
  if (running) return
  if (!getEnabled() || !isPaired()) return
  const p = getPairing()
  if (!p) return
  running = true
  transportStatus = 'connecting'
  sub = subscribe(
    p.relay,
    linkTopics(p).toHost,
    (body) => onRelayContent(body),
    (s) => {
      transportStatus = s
      emit()
    }
  )
  unsubFeatures = onFeatureChange(() => publishState())
  unsubSbFeatures = onSbFeatureChange(() => publishState())
  // Publish current state once so a phone that is already open gets it promptly.
  void writeState()
}

function stopRuntime(): void {
  if (!running) return
  running = false
  transportStatus = 'offline'
  if (sub) {
    sub.stop()
    sub = null
  }
  if (editThrottle) {
    clearTimeout(editThrottle)
    editThrottle = null
  }
  if (unsubFeatures) {
    unsubFeatures()
    unsubFeatures = null
  }
  if (unsubSbFeatures) {
    unsubSbFeatures()
    unsubSbFeatures = null
  }
  svmFocus = null
  svmDetailCache = null
  sbFocus = null
  sbSettingsCache = null
  chunks.clear()
  clearActivity()
}

export function setupLink(getWindow: () => BrowserWindow | null): () => void {
  function emitImpl(): void {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(LINK.event, uiState())
  }
  // expose emit to module scope
  emit = emitImpl

  if (getEnabled() && isPaired()) startRuntime()
  // Keep-online holds are independent of the relay: the PC hosts, so a bot the
  // phone turned on stays connected even while the phone is away or the relay is off.
  applyKeptBots()

  ipcMain.handle(LINK.getState, () => uiState())

  ipcMain.handle(LINK.setEnabled, (_e, on: boolean) => {
    storeSetEnabled(on === true)
    if (on) startRuntime()
    else stopRuntime()
    emitImpl()
    return uiState()
  })

  ipcMain.handle(LINK.beginPair, async (_e, relay?: string) => {
    const res = await beginPair(typeof relay === 'string' ? relay : undefined)
    // a new pairing: restart the subscription if the module is on
    stopRuntime()
    if (getEnabled()) startRuntime()
    emitImpl()
    return { payload: res.payload }
  })

  ipcMain.handle(LINK.confirmPair, () => uiState()) // no handshake step in this model

  ipcMain.handle(LINK.unpair, async () => {
    stopRuntime()
    await unpair().catch(() => {})
    clearPairing()
    emitImpl()
    return uiState()
  })

  return () => {
    stopRuntime()
    releaseKeptBots()
    ipcMain.removeHandler(LINK.getState)
    ipcMain.removeHandler(LINK.setEnabled)
    ipcMain.removeHandler(LINK.beginPair)
    ipcMain.removeHandler(LINK.confirmPair)
    ipcMain.removeHandler(LINK.unpair)
  }
}

// set by setupLink; a no-op until then
let emit: () => void = () => {}
