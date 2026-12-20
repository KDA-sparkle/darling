// Runtime + IPC for the PC <-> phone link (the HOST side).
//
// When the module is on and a pairing exists, it listens on the relay channel
// through the chosen bot (the phone POSTs commands via the webhook, the bot sees
// them over the gateway), applies each command to the existing toggles, writes
// an ack, and keeps editing the fixed state message (with a heartbeat) so the
// phone always has fresh state. The bot token is read only to listen; it never
// leaves the PC and is never put on the wire.

import { BrowserWindow, ipcMain } from 'electron'
import {
  LINK,
  LINK_ACK_KEEP,
  LINK_PROTOCOL_VERSION,
  LINK_STATE_HEARTBEAT_MS,
  LINK_STATE_MIN_EDIT_MS,
  type LinkAck,
  type LinkCommand,
  type LinkEnvelope,
  type LinkMessage,
  type LinkSnapshot,
  type LinkUiState
} from '@shared/link'
import { botHub } from '../../bots/hub'
import { listBots, revealBot } from '../../bots/vault'
import { open, seal } from './crypto'
import { buildFeatures, buildSbFeatures, onFeatureChange, onSbFeatureChange, setFeature, setSbFeature } from './snapshot'
import {
  acceptRemoteSeq,
  clearPairing,
  encryptionAvailable,
  getBotId,
  getEnabled,
  getKeptBots,
  getPairing,
  isPaired,
  nextOutSeq,
  setBotId,
  setBotKept,
  setEnabled as storeSetEnabled
} from './store'
import { beginPair, unpair } from './pairing'
import { writeFixed } from './transport'

// GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT (the last is privileged; needed to read command content).
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15)
const CONSUMER = 'link'
/**
 * A separate hub hold, one the remote controls per bot (setBotEnabled). It is
 * independent of the relay listener: a bot the phone turned on stays online
 * even while the phone is away, because the PC is the host. Reference-counted
 * by the hub, so it never fights another consumer that also wants the bot.
 */
const KEEP = 'link-keep'

let running = false
let heartbeat: ReturnType<typeof setInterval> | null = null
let editThrottle: ReturnType<typeof setTimeout> | null = null
let lastEditAt = 0
let pendingState = false
let unsubFeatures: (() => void) | null = null
let unsubSbFeatures: (() => void) | null = null
const acks: LinkAck[] = []
// chunk reassembly for phone -> host: mid -> { parts, got, at }
const chunks = new Map<string, { parts: number; got: Map<number, string>; at: number }>()
// hard caps so a forged (but authenticated) frame cannot grow memory without bound
const CHUNK_MAX_PARTS = 8
const CHUNK_TTL_MS = 30_000

function sweepChunks(now: number): void {
  for (const [mid, agg] of chunks) if (now - agg.at > CHUNK_TTL_MS) chunks.delete(mid)
}

function uiState(): LinkUiState {
  const botId = getBotId()
  const p = getPairing()
  return {
    enabled: getEnabled(),
    paired: isPaired(),
    encryptionAvailable: encryptionAvailable(),
    botId,
    channelId: p?.channelId ?? null,
    botCount: listBots().length,
    link: botId ? botHub.statusOf(botId).link : 'offline'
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
  return { hostOnline: true, bots, features: buildFeatures(), sbFeatures: buildSbFeatures() }
}

async function writeState(): Promise<void> {
  const p = getPairing()
  if (!p) return
  const msg: LinkMessage = { t: 'state', snapshot: buildSnapshot(), at: Date.now() }
  const env = seal(p.key, JSON.stringify(msg), { v: LINK_PROTOCOL_VERSION, from: 'host', seq: nextOutSeq() })
  await writeFixed(p, p.stateMessageId, env).catch(() => {})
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
  const p = getPairing()
  if (!p) return
  const msg: LinkMessage = { t: 'acks', items: acks.slice(-LINK_ACK_KEEP), at: Date.now() }
  const env = seal(p.key, JSON.stringify(msg), { v: LINK_PROTOCOL_VERSION, from: 'host', seq: nextOutSeq() })
  await writeFixed(p, p.ackMessageId, env).catch(() => {})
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
    if (cmd.kind === 'setBotEnabled') {
      if (!listBots().some((b) => b.id === cmd.botId)) return { ok: false, error: 'unknown bot' }
      if (cmd.on && !applyKeep(cmd.botId, true)) return { ok: false, error: 'no token' }
      if (!cmd.on) applyKeep(cmd.botId, false)
      setBotKept(cmd.botId, cmd.on)
      return { ok: true }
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
  const botId = getBotId()
  const p = getPairing()
  if (!botId || !p) return
  const token = revealBot(botId)
  if (!token) return
  running = true
  botHub.acquire(botId, CONSUMER, token, INTENTS, {
    onMessage: (msg) => {
      if (msg.channelId === p.channelId) onRelayContent(msg.content)
    },
    onStatus: () => emit()
  })
  unsubFeatures = onFeatureChange(() => publishState())
  unsubSbFeatures = onSbFeatureChange(() => publishState())
  heartbeat = setInterval(() => void writeState(), LINK_STATE_HEARTBEAT_MS)
  void writeState()
}

function stopRuntime(): void {
  if (!running) return
  running = false
  const botId = getBotId()
  if (botId) botHub.release(botId, CONSUMER)
  if (heartbeat) {
    clearInterval(heartbeat)
    heartbeat = null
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
  chunks.clear()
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

  ipcMain.handle(LINK.beginPair, async (_e, botId: string, channelId: string) => {
    const res = await beginPair(String(botId), String(channelId))
    setBotId(String(botId))
    // a new pairing: restart the listener if the module is on
    stopRuntime()
    if (getEnabled()) startRuntime()
    emitImpl()
    return { payload: res.payload }
  })

  ipcMain.handle(LINK.confirmPair, () => uiState()) // no handshake step in the webhook model

  ipcMain.handle(LINK.unpair, async () => {
    stopRuntime()
    await unpair().catch(() => {})
    clearPairing()
    setBotId(null)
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
