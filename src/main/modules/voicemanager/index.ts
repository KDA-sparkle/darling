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

export function setupVoiceManager(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'voicemanager')
  const file = join(dir, 'config.json')
  const teleFile = join(dir, 'telemetry.json')

  let accountId: string | null = null
  let automation: VmAutomation = { ...VM_DEFAULT_AUTOMATION }
  let secondaryIds: string[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw && raw.automation && typeof raw.automation === 'object') {
        automation = { ...VM_DEFAULT_AUTOMATION, ...raw.automation }
      }
      if (raw && Array.isArray(raw.secondaryIds)) {
        secondaryIds = raw.secondaryIds.filter((x: unknown) => typeof x === 'string')
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  let totalSeconds = 0
  let sessions: VmSession[] = []
  try {
    if (existsSync(teleFile)) {
      const raw = JSON.parse(readFileSync(teleFile, 'utf8'))
      if (raw && typeof raw.totalSeconds === 'number') totalSeconds = raw.totalSeconds
      if (raw && Array.isArray(raw.sessions)) sessions = raw.sessions.slice(-MAX_SESSIONS)
    }
  } catch (err) {
    flog.warn(`télémétrie illisible : ${(err as Error).message}`)
  }

  const saveConfig = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, automation, secondaryIds }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }
  const saveTelemetry = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(teleFile, JSON.stringify({ totalSeconds, sessions }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde télémétrie échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (VoiceDriver as unknown as { new (): DriverLike })()
  driver.setAutomation(automation)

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
    return secondaryIds.map((id) => {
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

  const state = (): VmState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    inVoice: voice.inVoice,
    channelId: voice.channelId,
    channelName: voice.channelName,
    guildName: voice.guildName,
    mute: voice.mute,
    deaf: voice.deaf,
    stream: voice.stream,
    video: voice.video,
    totalSeconds,
    sessionStart: voice.sessionStart,
    sessions,
    participants,
    automation,
    secondaryIds,
    secondaries: secondaries(),
    logs
  })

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
    totalSeconds += s.seconds
    sessions = [...sessions, s].slice(-MAX_SESSIONS)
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
    for (const id of secondaryIds) {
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
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      saveConfig()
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
    automation = { ...automation, ...(patch || {}) }
    saveConfig()
    driver.setAutomation(automation)
    push()
    return state()
  })

  ipcMain.handle(VM.clearHistory, (): VmState => {
    totalSeconds = 0
    sessions = []
    saveTelemetry()
    return state()
  })

  ipcMain.handle(VM.setSecondaries, (_e, ids: string[]): VmState => {
    secondaryIds = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x !== accountId) : []
    saveConfig()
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

  flog.info('module Voice Manager prêt')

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
