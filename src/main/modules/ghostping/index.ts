import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GP, type GpAccountRef, type GpConfig, type GpLink, type GpState } from '@shared/ghostping'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GhostPingDriver from './ghost.js'

const flog = moduleLog('ghostping')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GpConfig = {
  webhookUrl: '',
  directMentions: true,
  roleMentions: true,
  everyoneMentions: false,
  deletedDms: true,
  mentionMe: true
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<GpConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupGhostPing(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'ghostping')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: GpConfig = { ...DEFAULT_CONFIG }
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

  const driver = new (GhostPingDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: GpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let caught = 0
  let logs: GpState['logs'] = []

  const accounts = (): GpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GpState => ({ link, tag, error, accountId, accounts: accounts(), config, caught, logs })

  const push = (): void => {
    getWindow()?.webContents.send(GP.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('count', () => {
    caught += 1
    push()
  })

  // Shared connection through the hub (one login per account for all features).
  const consumer = makeConsumer({
    id: 'ghostping',
    nameKey: 'mod.ghostping.name',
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

  ipcMain.handle(GP.getState, (): GpState => state())
  ipcMain.handle(GP.setAccount, (_e, id: string | null): GpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GP.setConfig, (_e, patch: Partial<GpConfig>): GpState => {
    config = { ...config, ...(patch || {}) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(GP.connect, async (): Promise<GpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(GP.disconnect, (): GpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(GP.test, async () => {
    return driver.test()
  })
  ipcMain.handle(GP.clearLog, (): GpState => {
    logs = []
    return state()
  })

  flog.info('module Ghost Ping Logger prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GP.getState)
    ipcMain.removeHandler(GP.setAccount)
    ipcMain.removeHandler(GP.setConfig)
    ipcMain.removeHandler(GP.connect)
    ipcMain.removeHandler(GP.disconnect)
    ipcMain.removeHandler(GP.test)
    ipcMain.removeHandler(GP.clearLog)
  }
}
