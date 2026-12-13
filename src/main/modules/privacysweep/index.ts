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
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

  const driver = new (PrivacySweepDriver as unknown as { new (): DriverLike })()
  // Load the current account's config into the driver.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
  }
  applyToDriver()

  let link: PsLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let scanning = false
  let findings: PsFinding[] = []
  let stats: PsStats = { scanned: 0, flagged: 0, deleted: 0, failed: 0 }
  let logs: PsLog[] = []

  const accounts = (): PsAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PsState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    config: store.getConfig(currentId()),
    scanning,
    findings,
    stats,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PS.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('scanning', (on) => {
    scanning = on
    if (on) {
      findings = []
      stats = { scanned: 0, flagged: 0, deleted: 0, failed: 0 }
    }
    push()
  })
  driver.on('finding', (f) => {
    findings = [...findings, f]
    push()
  })
  driver.on('stats', (s) => {
    stats = { ...stats, scanned: s.scanned, flagged: s.flagged }
    push()
  })
  driver.on('removed', (r) => {
    if (r.ok) {
      findings = findings.filter((f) => !(f.channelId === r.channelId && f.messageId === r.messageId))
      stats = { ...stats, deleted: stats.deleted + 1, flagged: Math.max(0, stats.flagged - 1) }
    } else {
      stats = { ...stats, failed: stats.failed + 1 }
    }
    push()
  })
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'privacysweep',
    nameKey: 'mod.privacysweep.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Findings and stats came from the previous account: start clean.
      findings = []
      stats = { scanned: 0, flagged: 0, deleted: 0, failed: 0 }
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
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

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PS.getState, (): PsState => state())
  ipcMain.handle(PS.setAccount, (_e, id: string | null): PsState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(PS.connect, async (): Promise<PsState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(PS.disconnect, (): PsState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(PS.setConfig, (_e, patch: Partial<PsConfig>): PsState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(PS.scan, async (): Promise<PsState> => {
    void driver.scan()
    return state()
  })
  ipcMain.handle(PS.stop, (): PsState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(PS.deleteOne, async (_e, channelId: string, messageId: string): Promise<PsState> => {
    await driver.deleteOne(channelId, messageId)
    return state()
  })
  ipcMain.handle(PS.deleteAll, async (): Promise<PsState> => {
    await driver.deleteAll([...findings])
    return state()
  })
  ipcMain.handle(PS.clearFindings, (): PsState => {
    findings = []
    push()
    return state()
  })
  ipcMain.handle(PS.clearLog, (): PsState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Privacy Sweep prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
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
