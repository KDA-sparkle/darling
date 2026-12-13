import { BrowserWindow, ipcMain } from 'electron'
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
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

function sanitize(c: SdConfig): SdConfig {
  return {
    enabled: c.enabled !== false,
    minChannels: Math.max(2, Math.min(50, Number(c.minChannels) || 3)),
    windowSeconds: Math.max(3, Math.min(300, Number(c.windowSeconds) || 15)),
    minAttachments: Math.max(0, Math.min(50, Number(c.minAttachments) || 4)),
    autoBlock: c.autoBlock !== false,
    autoDelete: c.autoDelete !== false,
    autoKick: c.autoKick === true,
    autoBan: c.autoBan === true
  }
}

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

interface Activity {
  stats: SdStats
  incidents: SdIncident[]
}

export function setupScamDetector(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + stats/incidents (hub rework, Option B).
  const store = createPerAccountStore<SdConfig>({
    module: 'scamdetector',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { stats: { ...ZERO_STATS }, incidents: [] }
    let a = activity.get(id)
    if (!a) {
      a = { stats: { ...ZERO_STATS }, incidents: [] }
      activity.set(id, a)
    }
    return a
  }

  const driver = new (ScamDetectorDriver as unknown as { new (): DriverLike })()

  let link: SdLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: SdState['logs'] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): SdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  const id0 = currentId()
  if (id0) store.setEnabled(id0, store.getConfig(id0).enabled !== false)
  applyToDriver()

  const state = (): SdState => {
    const id = currentId()
    const a = actFor(id)
    return { link, tag, error, accountId: id, accounts: accounts(), config: store.getConfig(id), stats: a.stats, incidents: a.incidents, logs }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SD.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('stats', (s) => {
    actFor(currentId()).stats = s
    push()
  })
  driver.on('incident', (i) => {
    const a = actFor(currentId())
    a.incidents = [i, ...a.incidents].slice(0, MAX_INCIDENTS)
    push()
  })

  const consumer = makeConsumer({
    id: 'scamdetector',
    nameKey: 'mod.scamdetector.name',
    getActivity: () => ({ count: actFor(currentId()).stats.caught, labelKey: 'sbact.caught' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      applyToDriver()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    onActiveChange: (on) => {
      const id = currentId()
      store.patchConfig(id, { enabled: on })
      store.setEnabled(id, on)
      applyToDriver()
      push()
    }
  })

  ipcMain.handle(SD.getState, (): SdState => state())
  ipcMain.handle(SD.setAccount, (_e, id: string | null): SdState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SD.setConfig, (_e, patch: Partial<SdConfig>): SdState => {
    const id = currentId()
    const cfg = store.patchConfig(id, patch || {})
    store.setEnabled(id, cfg.enabled !== false)
    applyToDriver()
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
    actFor(currentId()).incidents = []
    return state()
  })
  ipcMain.handle(SD.clearLog, (): SdState => {
    logs = []
    return state()
  })

  flog.info('module Scam Detector prêt (config par compte)')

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
