import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { DU, DU_DEFAULT_CONFIG, DU_MAX_LIMIT, type DuAccountRef, type DuConfig, type DuLink, type DuLog, type DuProgress, type DuState } from '@shared/dump'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import DumpDriver from './dump.js'

const flog = moduleLog('dump')
const MAX_LOGS = 120

interface StatusEvent {
  link: DuLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: DuConfig): void
  setOutDir(dir: string): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  getLastFolder(): string | null
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: DuLog) => void): void
  on(event: 'progress', cb: (p: DuProgress) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function sanitizeConfig(c: DuConfig): DuConfig {
  return {
    ...c,
    channelId: String(c.channelId ?? '').replace(/\D/g, ''),
    limit: Math.max(0, Math.min(DU_MAX_LIMIT, Number(c.limit) || 0))
  }
}

export function setupDump(getWindow: () => BrowserWindow | null): () => void {
  const outDir = join(app.getPath('downloads'), 'Darling Dumps')
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<DuConfig>({
    module: 'dump',
    defaults: { ...DU_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  const driver = new (DumpDriver as unknown as { new (): DriverLike })()
  // Push the current account's config into the driver.
  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }
  applyToDriver()
  driver.setOutDir(outDir)

  let link: DuLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let progress: DuProgress = { running: false, fetched: 0, lastPath: null }
  let logs: DuLog[] = []

  const accounts = (): DuAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DuState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    config: store.getConfig(currentId()),
    progress,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(DU.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('progress', (p) => {
    progress = p
    push()
  })
  driver.on('running', (r) => {
    progress = { ...progress, running: r }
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
    id: 'dump',
    nameKey: 'mod.dump.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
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
  ipcMain.handle(DU.getState, (): DuState => state())
  ipcMain.handle(DU.setAccount, (_e, id: string | null): DuState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(DU.connect, async (): Promise<DuState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(DU.disconnect, (): DuState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(DU.setConfig, (_e, patch: Partial<DuConfig>): DuState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    push()
    return state()
  })
  ipcMain.handle(DU.run, async (): Promise<DuState> => {
    void driver.run()
    return state()
  })
  ipcMain.handle(DU.stop, (): DuState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(DU.openFolder, async (): Promise<DuState> => {
    try {
      const target = driver.getLastFolder() || outDir
      if (!existsSync(target)) mkdirSync(target, { recursive: true })
      await shell.openPath(target)
    } catch (err) {
      flog.warn(`ouverture dossier : ${(err as Error).message}`)
    }
    return state()
  })
  ipcMain.handle(DU.clearLog, (): DuState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Dump prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DU.getState)
    ipcMain.removeHandler(DU.setAccount)
    ipcMain.removeHandler(DU.connect)
    ipcMain.removeHandler(DU.disconnect)
    ipcMain.removeHandler(DU.setConfig)
    ipcMain.removeHandler(DU.run)
    ipcMain.removeHandler(DU.stop)
    ipcMain.removeHandler(DU.openFolder)
    ipcMain.removeHandler(DU.clearLog)
  }
}
