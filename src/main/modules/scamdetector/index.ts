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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // config.enabled may only switch an account off: it is true by default and kept
  // from old files, so turning an account on stays a user action.
  for (const id of store.accountIds()) {
    if (store.getConfig(id).enabled === false) store.setEnabled(id, false)
  }

  const logsByAcct = new Map<string, SdState['logs']>()
  const logsFor = (id: string | null): SdState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): SdAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SdState => {
    const id = currentId()
    const a = actFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as SdLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: { ...store.getConfig(id), enabled: store.getEnabled(id) },
      stats: a.stats,
      incidents: a.incidents,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SD.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (ScamDetectorDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('stats', (s) => {
      actFor(id).stats = s
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('incident', (i) => {
      const a = actFor(id)
      a.incidents = [i, ...a.incidents].slice(0, MAX_INCIDENTS)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<SdConfig>({
    id: 'scamdetector',
    nameKey: 'mod.scamdetector.name',
    store,
    createDriver,
    // config.enabled is the driver's source of truth: keep it true while running.
    onAttach: (id, driver) => (driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: true }),
    // stored at the click: a login that fails must not undo it at the next launch
    onChoice: (id, on) => {
      if (on) store.patchConfig(id, { enabled: true })
    },
    onActiveChange: (id, driver, on) => {
      // stopping (quit included) is not stored: the account flag alone decides the resume
      if (on) store.patchConfig(id, { enabled: true })
      ;(driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: on })
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: actFor(id).stats.caught, labelKey: 'sbact.caught' })
  })

  void multi.resumeSaved()

  ipcMain.handle(SD.getState, (): SdState => state())
  ipcMain.handle(SD.setAccount, (_e, id: string | null): SdState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(SD.setConfig, async (_e, patch: Partial<SdConfig>): Promise<SdState> => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    // Toggling `enabled` starts/stops this account's detector; any other change
    // just updates the live driver.
    if (patch && 'enabled' in patch) {
      await multi.setEnabledFor(id, next.enabled !== false)
    } else {
      ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
    }
    return state()
  })
  ipcMain.handle(SD.connect, async (): Promise<SdState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(SD.disconnect, (): SdState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(SD.clearIncidents, (): SdState => {
    actFor(currentId()).incidents = []
    return state()
  })
  ipcMain.handle(SD.clearLog, (): SdState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Scam Detector prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('scamdetector', {
    fields: [
      { kind: 'number', key: 'minChannels', label: 'Salons différents pour alerter', labelEn: 'Distinct channels to alert', min: 2, max: 50, step: 1 },
      { kind: 'number', key: 'windowSeconds', label: 'Fenêtre (s)', labelEn: 'Window (s)', min: 3, max: 300, step: 1 },
      { kind: 'number', key: 'minAttachments', label: 'Pièces jointes min', labelEn: 'Min attachments', min: 0, max: 50, step: 1 },
      { kind: 'toggle', key: 'autoBlock', label: 'Bloquer l’auteur', labelEn: 'Block the author' },
      { kind: 'toggle', key: 'autoDelete', label: 'Supprimer les messages', labelEn: 'Delete the messages' },
      { kind: 'toggle', key: 'autoKick', label: 'Expulser', labelEn: 'Kick' },
      { kind: 'toggle', key: 'autoBan', label: 'Bannir', labelEn: 'Ban' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<SdConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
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
    ipcMain.removeHandler(SD.getState)
    ipcMain.removeHandler(SD.setAccount)
    ipcMain.removeHandler(SD.setConfig)
    ipcMain.removeHandler(SD.connect)
    ipcMain.removeHandler(SD.disconnect)
    ipcMain.removeHandler(SD.clearIncidents)
    ipcMain.removeHandler(SD.clearLog)
  }
}
