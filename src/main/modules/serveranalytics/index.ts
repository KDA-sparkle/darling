import { BrowserWindow, ipcMain } from 'electron'
import {
  SAN,
  type SanAccountRef,
  type SanConfig,
  type SanGuild,
  type SanLink,
  type SanLog,
  type SanReport,
  type SanState
} from '@shared/serveranalytics'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import ServerAnalyticsDriver from './analyze.js'

const flog = moduleLog('serveranalytics')
const MAX_LOGS = 60

const DEFAULT_CONFIG: SanConfig = { selectedGuildId: '' }

function sanitize(c: SanConfig): SanConfig {
  const id = String(c.selectedGuildId ?? '').replace(/\D/g, '')
  return { selectedGuildId: /^\d{5,25}$/.test(id) ? id : '' }
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<SanConfig>): void
  listGuilds(): SanGuild[]
  analyze(guildId: string): Promise<SanReport | null>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: SanGuild[]) => void): void
  on(event: 'report', cb: (r: SanReport) => void): void
}

export function setupServerAnalytics(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (which server is selected). Snapshot reports are kept per
  // account in memory (hub rework, Option B).
  const store = createPerAccountStore<SanConfig>({
    module: 'serveranalytics',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  // Reports, live guild list, analyzing flag and logs kept per account, so
  // several accounts stay connected at once (hub rework, Phase 3).
  const reports = new Map<string, SanReport>()
  const guildsByAcct = new Map<string, SanGuild[]>()
  const analyzingByAcct = new Map<string, boolean>()
  const logsByAcct = new Map<string, SanLog[]>()
  const logsFor = (id: string | null): SanLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const reportFor = (id: string | null): SanReport | null => (id ? reports.get(id) ?? null : null)
  const accounts = (): SanAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SanState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as SanLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      config: store.getConfig(id),
      report: reportFor(id),
      analyzing: id ? analyzingByAcct.get(id) === true : false,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SAN.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (ServerAnalyticsDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('guilds', (g) => {
      guildsByAcct.set(id, g)
      sendIfSelected(id)
    })
    driver.on('report', (r) => {
      reports.set(id, r)
      analyzingByAcct.set(id, false)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<SanConfig>({
    id: 'serveranalytics',
    nameKey: 'mod.serveranalytics.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => guildsByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') guildsByAcct.set(id, [])
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(SAN.getState, (): SanState => state())
  ipcMain.handle(SAN.setAccount, (_e, id: string | null): SanState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(SAN.setConfig, (_e, patch: Partial<SanConfig>): SanState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    return state()
  })
  ipcMain.handle(SAN.connect, async (): Promise<SanState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(SAN.disconnect, (): SanState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(SAN.refresh, (): SanState => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (id && d) guildsByAcct.set(id, d.listGuilds())
    return state()
  })
  ipcMain.handle(SAN.analyze, async (_e, guildId: string): Promise<SanState> => {
    const gid = String(guildId || '').trim()
    if (!/^\d{5,25}$/.test(gid)) return state()
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    store.patchConfig(id, { selectedGuildId: gid })
    if (!id || !d) return state()
    d.setConfig(store.getConfig(id))
    analyzingByAcct.set(id, true)
    push()
    try {
      await d.analyze(gid)
    } catch (err) {
      flog.error(`analyse échouée : ${(err as Error).message}`)
    }
    analyzingByAcct.set(id, false)
    push()
    return state()
  })
  ipcMain.handle(SAN.clearLog, (): SanState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Server Analytics prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(SAN.getState)
    ipcMain.removeHandler(SAN.setAccount)
    ipcMain.removeHandler(SAN.setConfig)
    ipcMain.removeHandler(SAN.connect)
    ipcMain.removeHandler(SAN.disconnect)
    ipcMain.removeHandler(SAN.refresh)
    ipcMain.removeHandler(SAN.analyze)
    ipcMain.removeHandler(SAN.clearLog)
  }
}
