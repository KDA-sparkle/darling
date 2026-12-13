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
import { makeConsumer } from '../../selfbot/consumer'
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

  const reports = new Map<string, SanReport>()

  const driver = new (ServerAnalyticsDriver as unknown as { new (): DriverLike })()

  let link: SanLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: SanGuild[] = []
  let analyzing = false
  let logs: SanLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const reportFor = (id: string | null): SanReport | null => (id ? reports.get(id) ?? null : null)
  const accounts = (): SanAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()

  const state = (): SanState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      guilds,
      config: store.getConfig(id),
      report: reportFor(id),
      analyzing,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SAN.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('report', (r) => {
    const id = currentId()
    if (id) reports.set(id, r)
    analyzing = false
    push()
  })

  const consumer = makeConsumer({
    id: 'serveranalytics',
    nameKey: 'mod.serveranalytics.name',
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
      if (l !== 'online') guilds = []
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(SAN.getState, (): SanState => state())
  ipcMain.handle(SAN.setAccount, (_e, id: string | null): SanState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(SAN.setConfig, (_e, patch: Partial<SanConfig>): SanState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })
  ipcMain.handle(SAN.connect, async (): Promise<SanState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(SAN.disconnect, (): SanState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(SAN.refresh, (): SanState => {
    guilds = driver.listGuilds()
    return state()
  })
  ipcMain.handle(SAN.analyze, async (_e, guildId: string): Promise<SanState> => {
    const id = String(guildId || '').trim()
    if (!/^\d{5,25}$/.test(id)) return state()
    store.patchConfig(currentId(), { selectedGuildId: id })
    applyToDriver()
    analyzing = true
    push()
    try {
      await driver.analyze(id)
    } catch (err) {
      flog.error(`analyse échouée : ${(err as Error).message}`)
    }
    analyzing = false
    push()
    return state()
  })
  ipcMain.handle(SAN.clearLog, (): SanState => {
    logs = []
    return state()
  })

  flog.info('module Server Analytics prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
