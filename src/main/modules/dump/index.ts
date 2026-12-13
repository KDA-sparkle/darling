import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DU, DU_DEFAULT_CONFIG, DU_MAX_LIMIT, type DuAccountRef, type DuConfig, type DuLink, type DuLog, type DuProgress, type DuState } from '@shared/dump'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

export function setupDump(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'dump')
  const file = join(dir, 'config.json')
  const outDir = join(app.getPath('downloads'), 'Darling Dumps')

  let accountId: string | null = null
  let config: DuConfig = { ...DU_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...DU_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (DumpDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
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
    accountId,
    accounts: accounts(),
    config,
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
    config = { ...config, ...(patch || {}) }
    if (patch && typeof patch.channelId === 'string') config.channelId = patch.channelId.replace(/\D/g, '')
    config.limit = Math.max(0, Math.min(DU_MAX_LIMIT, Number(config.limit) || 0))
    save()
    driver.setConfig(config)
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

  flog.info('module Dump prêt')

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
