import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  SD,
  type SdAccountRef,
  type SdConfig,
  type SdIncident,
  type SdLink,
  type SdState,
  type SdStats
} from '@shared/scamdetector'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import ScamDetectorDriver from './scam.js'

const flog = moduleLog('scamdetector')
const MAX_LOGS = 60
const MAX_INCIDENTS = 50

const DEFAULT_CONFIG: SdConfig = {
  enabled: true,
  minChannels: 3,
  windowSeconds: 15,
  minAttachments: 4,
  autoBlock: true,
  autoDelete: true,
  autoKick: false,
  autoBan: false
}
const ZERO_STATS: SdStats = { scanned: 0, caught: 0, deleted: 0, blocked: 0, kicked: 0, banned: 0 }

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<SdConfig>): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'stats', cb: (s: SdStats) => void): void
  on(event: 'incident', cb: (i: SdIncident) => void): void
}

export function setupScamDetector(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'scamdetector')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: SdConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (ScamDetectorDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: SdLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let stats: SdStats = { ...ZERO_STATS }
  let incidents: SdIncident[] = []
  let logs: SdState['logs'] = []

  const accounts = (): SdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SdState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    stats,
    incidents,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(SD.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('stats', (s) => {
    stats = s
    push()
  })
  driver.on('incident', (i) => {
    incidents = [i, ...incidents].slice(0, MAX_INCIDENTS)
    push()
  })

  const consumer = makeConsumer({
    id: 'scamdetector',
    nameKey: 'mod.scamdetector.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(SD.getState, (): SdState => state())
  ipcMain.handle(SD.setAccount, (_e, id: string | null): SdState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SD.setConfig, (_e, patch: Partial<SdConfig>): SdState => {
    config = { ...config, ...(patch || {}) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(SD.connect, async (): Promise<SdState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(SD.disconnect, (): SdState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SD.clearIncidents, (): SdState => {
    incidents = []
    return state()
  })
  ipcMain.handle(SD.clearLog, (): SdState => {
    logs = []
    return state()
  })

  flog.info('module Scam Detector prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(SD.getState)
    ipcMain.removeHandler(SD.setAccount)
    ipcMain.removeHandler(SD.setConfig)
    ipcMain.removeHandler(SD.connect)
    ipcMain.removeHandler(SD.disconnect)
    ipcMain.removeHandler(SD.clearIncidents)
    ipcMain.removeHandler(SD.clearLog)
  }
}
