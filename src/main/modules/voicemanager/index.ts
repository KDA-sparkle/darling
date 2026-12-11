import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { VM, type VmAccountRef, type VmFlag, type VmLink, type VmLog, type VmState } from '@shared/voicemanager'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import VoiceDriver from './voice.js'

const flog = moduleLog('voicemanager')
const MAX_LOGS = 60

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
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  join(channelId: string): Promise<void>
  leave(): void
  setFlag(flag: VmFlag, on: boolean): void
  disconnect(): void
  isOnline(): boolean
  voiceState(): VoiceEvent
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'voice', cb: (v: VoiceEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupVoiceManager(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'voicemanager')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw.accountId === 'string') accountId = raw.accountId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (VoiceDriver as unknown as { new (): DriverLike })()

  let link: VmLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let voice: VoiceEvent = driver.voiceState()
  let logs: VmLog[] = []

  const accounts = (): VmAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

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
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const connect = async (): Promise<void> => {
    if (!accountId) {
      error = 'aucun-compte'
      link = 'error'
      push()
      return
    }
    if (!listEntries().some((e) => e.id === accountId)) {
      error = 'compte-introuvable'
      link = 'error'
      push()
      return
    }
    const token = revealEntry(accountId)
    if (!token) {
      error = 'token-introuvable'
      link = 'error'
      push()
      return
    }
    link = 'connecting'
    error = null
    push()
    await driver.connect(token)
  }

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(VM.getState, (): VmState => state())

  ipcMain.handle(VM.setAccount, (_e, id: string | null): VmState => {
    accountId = id || null
    save()
    return state()
  })

  ipcMain.handle(VM.connect, async (): Promise<VmState> => {
    await connect()
    return state()
  })

  ipcMain.handle(VM.disconnect, (): VmState => {
    driver.disconnect()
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

  ipcMain.handle(VM.clearLogs, (): VmState => {
    logs = []
    return state()
  })

  flog.info('module Voice Manager prêt')

  return () => {
    try {
      driver.disconnect()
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
    ipcMain.removeHandler(VM.clearLogs)
  }
}
