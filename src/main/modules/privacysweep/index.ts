import { BrowserWindow, ipcMain } from 'electron'
import {
  PS,
  PS_DEFAULT_CONFIG,
  PS_MAX_LIMIT,
  type PsAccountRef,
  type PsConfig,
  type PsFinding,
  type PsLink,
  type PsLog,
  type PsState,
  type PsStats
} from '@shared/privacysweep'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import PrivacySweepDriver from './privacysweep.js'

const flog = moduleLog('privacysweep')
const MAX_LOGS = 60

interface StatusEvent {
  link: PsLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: PsConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  scan(): Promise<void>
  stop(): void
  deleteOne(channelId: string, messageId: string): Promise<{ ok: boolean }>
  deleteAll(findings: PsFinding[]): Promise<void>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: PsLog) => void): void
  on(event: 'scanning', cb: (on: boolean) => void): void
  on(event: 'finding', cb: (f: PsFinding) => void): void
  on(event: 'stats', cb: (s: { scanned: number; flagged: number }) => void): void
  on(event: 'removed', cb: (r: { channelId: string; messageId: string; ok: boolean }) => void): void
}

function sanitizeConfig(c: PsConfig): PsConfig {
  const next = { ...c }
  if (typeof next.channelId === 'string') next.channelId = next.channelId.replace(/\D/g, '')
  next.limit = Math.max(1, Math.min(PS_MAX_LIMIT, Number(next.limit) || 1))
  return next
}

export function setupPrivacySweep(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // sweep settings (channel, limit, patterns...).
  const store = createPerAccountStore<PsConfig>({
    module: 'privacysweep',
    defaults: { ...PS_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Scanning flag, findings, stats and logs kept per account, so several
  // accounts can sweep at once (hub rework, Phase 3).
  const ZERO_STATS = (): PsStats => ({ scanned: 0, flagged: 0, deleted: 0, failed: 0 })
  const scanningByAcct = new Map<string, boolean>()
  const findingsByAcct = new Map<string, PsFinding[]>()
  const findingsFor = (id: string | null): PsFinding[] => (id ? findingsByAcct.get(id) ?? [] : [])
  const statsByAcct = new Map<string, PsStats>()
  const statsFor = (id: string | null): PsStats => (id ? statsByAcct.get(id) ?? ZERO_STATS() : ZERO_STATS())
  const logsByAcct = new Map<string, PsLog[]>()
  const logsFor = (id: string | null): PsLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): PsAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PsState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as PsLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      scanning: id ? scanningByAcct.get(id) === true : false,
      findings: findingsFor(id),
      stats: statsFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(PS.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (PrivacySweepDriver as unknown as { new (): DriverLike })()
    driver.on('scanning', (on) => {
      scanningByAcct.set(id, on)
      if (on) {
        findingsByAcct.set(id, [])
        statsByAcct.set(id, ZERO_STATS())
      }
      sendIfSelected(id)
    })
    driver.on('finding', (f) => {
      findingsByAcct.set(id, [...findingsFor(id), f])
      sendIfSelected(id)
    })
    driver.on('stats', (s) => {
      statsByAcct.set(id, { ...statsFor(id), scanned: s.scanned, flagged: s.flagged })
      sendIfSelected(id)
    })
    driver.on('removed', (r) => {
      const cur = statsFor(id)
      if (r.ok) {
        findingsByAcct.set(id, findingsFor(id).filter((f) => !(f.channelId === r.channelId && f.messageId === r.messageId)))
        statsByAcct.set(id, { ...cur, deleted: cur.deleted + 1, flagged: Math.max(0, cur.flagged - 1) })
      } else {
        statsByAcct.set(id, { ...cur, failed: cur.failed + 1 })
      }
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<PsConfig>({
    id: 'privacysweep',
    nameKey: 'mod.privacysweep.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => {
      scanningByAcct.delete(id)
      findingsByAcct.delete(id)
      statsByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PS.getState, (): PsState => state())
  ipcMain.handle(PS.setAccount, (_e, id: string | null): PsState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(PS.connect, async (): Promise<PsState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(PS.disconnect, (): PsState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(PS.setConfig, (_e, patch: Partial<PsConfig>): PsState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
    push()
    return state()
  })
  ipcMain.handle(PS.scan, async (): Promise<PsState> => {
    void (multi.driverFor(currentId()) as DriverLike | null)?.scan()
    return state()
  })
  ipcMain.handle(PS.stop, (): PsState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(PS.deleteOne, async (_e, channelId: string, messageId: string): Promise<PsState> => {
    await (multi.driverFor(currentId()) as DriverLike | null)?.deleteOne(channelId, messageId)
    return state()
  })
  ipcMain.handle(PS.deleteAll, async (): Promise<PsState> => {
    const id = currentId()
    await (multi.driverFor(id) as DriverLike | null)?.deleteAll([...findingsFor(id)])
    return state()
  })
  ipcMain.handle(PS.clearFindings, (): PsState => {
    const id = currentId()
    if (id) findingsByAcct.set(id, [])
    push()
    return state()
  })
  ipcMain.handle(PS.clearLog, (): PsState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Privacy Sweep prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('privacysweep', {
    fields: [
      { kind: 'select', key: 'scope', label: 'Où chercher', labelEn: 'Where to scan', options: [{ value: 'dms', label: 'MP', labelEn: 'DMs' }, { value: 'servers', label: 'Serveurs', labelEn: 'Servers' }, { value: 'all', label: 'Partout', labelEn: 'Everywhere' }, { value: 'channel', label: 'Un salon', labelEn: 'One channel' }] },
      { kind: 'text', key: 'channelId', label: 'ID du salon (portée « Un salon »)', labelEn: 'Channel ID (scope \'One channel\')', max: 25, placeholder: '123456789012345678' },
      { kind: 'number', key: 'limit', label: 'Messages analysés par salon', labelEn: 'Messages scanned per channel', min: 1, max: 3000, step: 1 }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<PsConfig>)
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
    ipcMain.removeHandler(PS.getState)
    ipcMain.removeHandler(PS.setAccount)
    ipcMain.removeHandler(PS.connect)
    ipcMain.removeHandler(PS.disconnect)
    ipcMain.removeHandler(PS.setConfig)
    ipcMain.removeHandler(PS.scan)
    ipcMain.removeHandler(PS.stop)
    ipcMain.removeHandler(PS.deleteOne)
    ipcMain.removeHandler(PS.deleteAll)
    ipcMain.removeHandler(PS.clearFindings)
    ipcMain.removeHandler(PS.clearLog)
  }
}
