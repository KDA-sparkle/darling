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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  const IDLE_VOICE: VoiceEvent = {
    inVoice: false,
    channelId: null,
    channelName: null,
    guildName: null,
    mute: false,
    deaf: false,
    stream: false,
    video: false,
    sessionStart: null
  }

  // Live voice state, participants, secondary snapshots and logs, kept per
  // account so every enabled primary runs its own voice + 24/7 pool at once
  // (hub rework, Phase 3).
  const voiceByAcct = new Map<string, VoiceEvent>()
  const voiceFor = (id: string | null): VoiceEvent => (id ? voiceByAcct.get(id) ?? { ...IDLE_VOICE } : { ...IDLE_VOICE })
  const participantsByAcct = new Map<string, VmParticipant[]>()
  const participantsFor = (id: string | null): VmParticipant[] => (id ? participantsByAcct.get(id) ?? [] : [])
  const snapsByAcct = new Map<string, SecondarySnap[]>()
  const snapsFor = (id: string | null): SecondarySnap[] => (id ? snapsByAcct.get(id) ?? [] : [])
  const logsByAcct = new Map<string, VmLog[]>()
  const logsFor = (id: string | null): VmLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): VmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const secondaries = (id: string | null): VmSecondary[] => {
    const refs = listEntries()
    const snaps = snapsFor(id)
    return store.getConfig(id).secondaryIds.map((sid) => {
      const ref = refs.find((e) => e.id === sid)
      const snap = snaps.find((s) => s.id === sid)
      return {
        id: sid,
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
    const cfg = store.getConfig(id)
    const tele = teleFor(id)
    const voice = voiceFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as VmLink,
      tag: st.tag,
      error: st.error,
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
      participants: participantsFor(id),
      automation: cfg.automation,
      secondaryIds: cfg.secondaryIds,
      secondaries: secondaries(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(VM.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  // Resolve enrolled secondary tokens from the vault and hand them to an
  // account's live driver (its own separate 24/7 pool).
  const applySecondariesFor = (id: string): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (!d) return
    const refs = listEntries()
    const list: { id: string; token: string; label: string }[] = []
    for (const sid of store.getConfig(id).secondaryIds) {
      const ref = refs.find((e) => e.id === sid)
      if (!ref) continue
      const token = revealEntry(sid)
      if (token) list.push({ id: sid, token, label: ref.label })
    }
    d.syncSecondaries(list)
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (VoiceDriver as unknown as { new (): DriverLike })()
    driver.setAutomation(store.getConfig(id).automation)
    driver.on('voice', (v) => {
      voiceByAcct.set(id, v)
      sendIfSelected(id)
    })
    driver.on('session', (s) => {
      const tele = teleFor(id)
      tele.totalSeconds += s.seconds
      tele.sessions = [...tele.sessions, s].slice(-MAX_SESSIONS)
      saveTelemetry()
      sendIfSelected(id)
    })
    driver.on('participants', (p) => {
      participantsByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('secondaries', (s) => {
      snapsByAcct.set(id, s)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  // Shared connections: run the voice manager on every enabled account at once
  // through the hub. Each account's secondary 24/7 pool is its own multi-login
  // set, synced whenever that account's primary comes online.
  const multi = makeMultiConsumer<Stored>({
    id: 'voicemanager',
    nameKey: 'mod.voicemanager.name',
    store,
    createDriver,
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setAutomation(store.getConfig(id).automation)
      applySecondariesFor(id)
    },
    onDispose: (id) => {
      voiceByAcct.delete(id)
      participantsByAcct.delete(id)
      snapsByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') {
        flog.info(`compte connecté : ${tg ?? '?'}`)
        applySecondariesFor(id)
      } else if (l === 'error') {
        flog.error(`erreur : ${err ?? '?'}`)
      }
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(VM.getState, (): VmState => state())

  ipcMain.handle(VM.setAccount, (_e, id: string | null): VmState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })

  ipcMain.handle(VM.connect, async (): Promise<VmState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })

  ipcMain.handle(VM.disconnect, (): VmState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })

  ipcMain.handle(VM.join, async (_e, channelId: string): Promise<VmState> => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (d) {
      try {
        await d.join(String(channelId))
      } catch (err) {
        logsByAcct.set(id as string, [{ level: 'error', text: (err as Error).message, at: Date.now() }, ...logsFor(id)].slice(0, MAX_LOGS))
        flog.error((err as Error).message)
      }
    }
    return state()
  })

  ipcMain.handle(VM.leave, (): VmState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.leave()
    return state()
  })

  ipcMain.handle(VM.setFlag, (_e, payload: { flag: VmFlag; on: boolean }): VmState => {
    if (payload && payload.flag) (multi.driverFor(currentId()) as DriverLike | null)?.setFlag(payload.flag, !!payload.on)
    return state()
  })

  ipcMain.handle(VM.setAutomation, (_e, patch: Partial<VmAutomation>): VmState => {
    const id = currentId()
    const cfg = store.getConfig(id)
    store.patchConfig(id, { automation: { ...cfg.automation, ...(patch || {}) } })
    ;(multi.driverFor(id) as DriverLike | null)?.setAutomation(store.getConfig(id).automation)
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
    if (id && multi.isActiveFor(id)) applySecondariesFor(id)
    return state()
  })

  ipcMain.handle(VM.joinAll, async (_e, channelId?: string): Promise<VmState> => {
    await (multi.driverFor(currentId()) as DriverLike | null)?.joinAll(channelId ? String(channelId) : undefined)
    return state()
  })

  ipcMain.handle(VM.leaveAll, (): VmState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.leaveAll()
    return state()
  })

  ipcMain.handle(VM.leaveSecondary, (_e, id: string): VmState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.leaveSecondary(String(id))
    return state()
  })

  ipcMain.handle(VM.clearLogs, (): VmState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Voice Manager prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('voicemanager', {
    fields: [
      { kind: 'toggle', key: 'autoReconnect', label: 'Reconnexion auto', labelEn: 'Auto reconnect' },
      { kind: 'toggle', key: 'leaveWhenAlone', label: 'Partir quand je suis seul', labelEn: 'Leave when alone' },
      { kind: 'toggle', key: 'autoFollow', label: 'Suivre quelqu’un', labelEn: 'Follow someone' },
      { kind: 'text', key: 'followTargetId', label: 'ID de la personne à suivre', labelEn: 'ID of the person to follow', max: 25, placeholder: '123456789012345678' },
      { kind: 'select', key: 'disconnectMinutes', label: 'Quitter le vocal après', labelEn: 'Leave voice after', options: [{ value: '0', label: 'Jamais', labelEn: 'Never' }, { value: '5', label: '5 min', labelEn: '5 min' }, { value: '15', label: '15 min', labelEn: '15 min' }, { value: '30', label: '30 min', labelEn: '30 min' }, { value: '60', label: '1 h', labelEn: '1 h' }, { value: '120', label: '2 h', labelEn: '2 h' }] }
    ],
    read: (accountId) => store.getConfig(accountId).automation,
    apply: (accountId, key, value) => {
      const cfg = store.getConfig(accountId)
      const v = key === 'disconnectMinutes' ? Number(value) : value
      store.patchConfig(accountId, { automation: { ...cfg.automation, [key]: v } as VmAutomation })
      ;(multi.driverFor(accountId) as DriverLike | null)?.setAutomation(store.getConfig(accountId).automation)
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
    try {
      multi.dispose()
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
