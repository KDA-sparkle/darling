import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  VM,
  VM_DEFAULT_AUTOMATION,
  type VmAccountRef,
  type VmAutomation,
  type VmFlag,
  type VmLink,
  type VmLog,
  type VmParticipant,
  type VmSecondary,
  type VmSession,
  type VmState
} from '@shared/voicemanager'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import VoiceDriver from './voice.js'

const flog = moduleLog('voicemanager')
const MAX_LOGS = 60
const MAX_SESSIONS = 200

interface StatusEvent {
  link: VmLink
  tag: string | null
  error: string | null
}
interface VoiceEvent {
  inVoice: boolean
  channelId: string | null
  channelName: string | null
  guildName: string | null
  mute: boolean
  deaf: boolean
  stream: boolean
  video: boolean
  sessionStart: number | null
}
interface SessionEvent {
  channelName: string
  guildName: string | null
  startedAt: number
  endedAt: number
  seconds: number
}
interface SecondarySnap {
  id: string
  link: VmLink
  inVoice: boolean
  channelId: string | null
  channelName: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  join(channelId: string): Promise<void>
  leave(): void
  setFlag(flag: VmFlag, on: boolean): void
  setAutomation(patch: Partial<VmAutomation>): void
  syncSecondaries(list: { id: string; token: string; label: string }[]): void
  joinAll(channelId?: string): Promise<void>
  leaveAll(): void
  leaveSecondary(id: string): void
  isOnline(): boolean
  voiceState(): VoiceEvent
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'voice', cb: (v: VoiceEvent) => void): void
  on(event: 'session', cb: (s: SessionEvent) => void): void
  on(event: 'participants', cb: (p: VmParticipant[]) => void): void
  on(event: 'secondaries', cb: (s: SecondarySnap[]) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

// What the per-account store keeps for each account (local shape: the shared
// VmState exposes these two as separate fields).
interface Stored {
  automation: VmAutomation
  secondaryIds: string[]
}
interface Telemetry {
  totalSeconds: number
  sessions: VmSession[]
}

const STORED_DEFAULT: Stored = { automation: { ...VM_DEFAULT_AUTOMATION }, secondaryIds: [] }

function sanitizeStored(c: Stored): Stored {
  return {
    automation: { ...VM_DEFAULT_AUTOMATION, ...(c.automation && typeof c.automation === 'object' ? c.automation : {}) },
    secondaryIds: Array.isArray(c.secondaryIds) ? c.secondaryIds.filter((x: unknown) => typeof x === 'string') : []
  }
}

function cleanTelemetry(raw: unknown): Telemetry {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    totalSeconds: typeof r.totalSeconds === 'number' ? r.totalSeconds : 0,
    sessions: Array.isArray(r.sessions) ? (r.sessions as VmSession[]).slice(-MAX_SESSIONS) : []
  }
}

export function setupVoiceManager(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'voicemanager')
  const file = join(dir, 'config.json')
  const teleFile = join(dir, 'telemetry.json')

  // Legacy flat file { accountId, automation, secondaryIds } has no `config`
  // key, so the store's own migration would drop it: read it first and seed it
  // onto that account once the store exists.
  let legacy: { id: string; stored: Stored } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && !raw.accounts && typeof raw.accountId === 'string') {
        legacy = { id: raw.accountId, stored: sanitizeStored({ automation: raw.automation, secondaryIds: raw.secondaryIds }) }
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Per-account config (hub rework, Option B): each account keeps its own
  // automation settings and its own 24/7 secondary pool.
  const store = createPerAccountStore<Stored>({
    module: 'voicemanager',
    defaults: STORED_DEFAULT,
    sanitize: sanitizeStored
  })
  if (legacy) {
    store.setConfig(legacy.id, legacy.stored)
    flog.info('ancienne config vocale reprise sur son compte')
  }

  // Voice time + session history, per account, in telemetry.json as
  // { accounts: { <id>: { totalSeconds, sessions } } }. The legacy flat
  // { totalSeconds, sessions } goes to the legacy account.
  const telemetry: Record<string, Telemetry> = {}
  try {
    if (existsSync(teleFile)) {
      const raw = JSON.parse(readFileSync(teleFile, 'utf8'))
      if (raw && raw.accounts && typeof raw.accounts === 'object') {
        for (const [id, t] of Object.entries(raw.accounts as Record<string, unknown>)) telemetry[id] = cleanTelemetry(t)
      } else if (raw && typeof raw === 'object') {
        const owner = legacy?.id ?? store.getCurrentAccountId()
        if (owner) telemetry[owner] = cleanTelemetry(raw)
      }
    }
  } catch (err) {
    flog.warn(`télémétrie illisible : ${(err as Error).message}`)
  }
  const saveTelemetry = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(teleFile, JSON.stringify({ accounts: telemetry }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde télémétrie échouée : ${(err as Error).message}`)
    }
  }
  saveTelemetry()
  const teleFor = (id: string | null): Telemetry => {
    if (!id) return { totalSeconds: 0, sessions: [] }
    if (!telemetry[id]) telemetry[id] = { totalSeconds: 0, sessions: [] }
    return telemetry[id]
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const current = (): Stored => store.getConfig(currentId())

  const driver = new (VoiceDriver as unknown as { new (): DriverLike })()
  driver.setAutomation(current().automation)

  // Load the current account's automation into the driver; its secondary pool
  // is synced as before, only while the primary is online.
  const applyToDriver = (): void => {
    driver.setAutomation(current().automation)
    if (driver.isOnline()) applySecondaries()
  }

  let link: VmLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let voice: VoiceEvent = driver.voiceState()
  let participants: VmParticipant[] = []
  let secondarySnaps: SecondarySnap[] = []
  let logs: VmLog[] = []

  const accounts = (): VmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const secondaries = (): VmSecondary[] => {
    const refs = listEntries()
    return current().secondaryIds.map((id) => {
      const ref = refs.find((e) => e.id === id)
      const snap = secondarySnaps.find((s) => s.id === id)
      return {
        id,
        label: ref ? ref.label : '(compte supprimé)',
        username: ref ? ref.username : null,
        link: snap ? snap.link : 'offline',
        inVoice: snap ? snap.inVoice : false,
        channelId: snap ? snap.channelId : null,
        channelName: snap ? snap.channelName : null
      }
    })
  }

  const state = (): VmState => {
    const id = currentId()
    const cfg = current()
    const tele = teleFor(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      inVoice: voice.inVoice,
      channelId: voice.channelId,
      channelName: voice.channelName,
      guildName: voice.guildName,
      mute: voice.mute,
      deaf: voice.deaf,
      stream: voice.stream,
      video: voice.video,
      totalSeconds: tele.totalSeconds,
      sessionStart: voice.sessionStart,
      sessions: tele.sessions,
      participants,
      automation: cfg.automation,
      secondaryIds: cfg.secondaryIds,
      secondaries: secondaries(),
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(VM.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('voice', (v) => {
    voice = v
    push()
  })
  driver.on('session', (s) => {
    const tele = teleFor(currentId())
    tele.totalSeconds += s.seconds
    tele.sessions = [...tele.sessions, s].slice(-MAX_SESSIONS)
    saveTelemetry()
    push()
  })
  driver.on('participants', (p) => {
    participants = p
    push()
  })
  driver.on('secondaries', (s) => {
    secondarySnaps = s
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  // Resolve enrolled secondary tokens from the vault and hand them to the driver.
  const applySecondaries = (): void => {
    const refs = listEntries()
    const list: { id: string; token: string; label: string }[] = []
    for (const id of current().secondaryIds) {
      const ref = refs.find((e) => e.id === id)
      if (!ref) continue
      const token = revealEntry(id)
      if (token) list.push({ id, token, label: ref.label })
    }
    driver.syncSecondaries(list)
  }

  // Shared connection: acquire / release the active account's single selfbot
  // login through the hub, and appear as an on/off script in the Selfbot panel.
  // The secondary 24/7 accounts stay a separate multi-login pool (each is a
  // different account), re-synced whenever the primary comes online.
  const consumer = makeConsumer({
    id: 'voicemanager',
    nameKey: 'mod.voicemanager.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') {
        flog.info(`compte connecté : ${tg ?? '?'}`)
        applySecondaries()
      } else if (l === 'error') {
        flog.error(`erreur : ${err ?? '?'}`)
      }
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(VM.getState, (): VmState => state())

  ipcMain.handle(VM.setAccount, (_e, id: string | null): VmState => {
    consumer.setAccount(id || null)
    return state()
  })

  ipcMain.handle(VM.connect, async (): Promise<VmState> => {
    await consumer.connect()
    return state()
  })

  ipcMain.handle(VM.disconnect, (): VmState => {
    consumer.disconnect()
    return state()
  })

  ipcMain.handle(VM.join, async (_e, channelId: string): Promise<VmState> => {
    try {
      await driver.join(String(channelId))
    } catch (err) {
      logs = [{ level: 'error', text: (err as Error).message, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
      flog.error((err as Error).message)
    }
    return state()
  })

  ipcMain.handle(VM.leave, (): VmState => {
    driver.leave()
    return state()
  })

  ipcMain.handle(VM.setFlag, (_e, payload: { flag: VmFlag; on: boolean }): VmState => {
    if (payload && payload.flag) driver.setFlag(payload.flag, !!payload.on)
    return state()
  })

  ipcMain.handle(VM.setAutomation, (_e, patch: Partial<VmAutomation>): VmState => {
    const cfg = current()
    store.patchConfig(currentId(), { automation: { ...cfg.automation, ...(patch || {}) } })
    driver.setAutomation(current().automation)
    push()
    return state()
  })

  ipcMain.handle(VM.clearHistory, (): VmState => {
    const id = currentId()
    if (id) telemetry[id] = { totalSeconds: 0, sessions: [] }
    saveTelemetry()
    return state()
  })

  ipcMain.handle(VM.setSecondaries, (_e, ids: string[]): VmState => {
    const id = currentId()
    store.patchConfig(id, {
      secondaryIds: Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x !== id) : []
    })
    if (driver.isOnline()) applySecondaries()
    return state()
  })

  ipcMain.handle(VM.joinAll, async (_e, channelId?: string): Promise<VmState> => {
    await driver.joinAll(channelId ? String(channelId) : undefined)
    return state()
  })

  ipcMain.handle(VM.leaveAll, (): VmState => {
    driver.leaveAll()
    return state()
  })

  ipcMain.handle(VM.leaveSecondary, (_e, id: string): VmState => {
    driver.leaveSecondary(String(id))
    return state()
  })

  ipcMain.handle(VM.clearLogs, (): VmState => {
    logs = []
    return state()
  })

  flog.info('module Voice Manager prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(VM.getState)
    ipcMain.removeHandler(VM.setAccount)
    ipcMain.removeHandler(VM.connect)
    ipcMain.removeHandler(VM.disconnect)
    ipcMain.removeHandler(VM.join)
    ipcMain.removeHandler(VM.leave)
    ipcMain.removeHandler(VM.setFlag)
    ipcMain.removeHandler(VM.setAutomation)
    ipcMain.removeHandler(VM.clearHistory)
    ipcMain.removeHandler(VM.setSecondaries)
    ipcMain.removeHandler(VM.joinAll)
    ipcMain.removeHandler(VM.leaveAll)
    ipcMain.removeHandler(VM.leaveSecondary)
    ipcMain.removeHandler(VM.clearLogs)
  }
}
