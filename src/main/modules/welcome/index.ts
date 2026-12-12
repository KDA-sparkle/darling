import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  WG,
  WG_DEFAULT_CONFIG,
  type WgAccountRef,
  type WgConfig,
  type WgLink,
  type WgLog,
  type WgState
} from '@shared/welcome'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GuardDriver from './guard.js'

const flog = moduleLog('welcome')
const MAX_LOGS = 80

interface StatusEvent {
  link: WgLink
  tag: string | null
  error: string | null
}
interface StatsEvent {
  guildName: string | null
  raidActive: boolean
  recentJoins: number
  greeted: number
  actioned: number
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: WgConfig): void
  testWelcome(): Promise<void>
  resetRaid(): void
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'stats', cb: (s: StatsEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupWelcome(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'welcome')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: WgConfig = { ...WG_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw && raw.config && typeof raw.config === 'object') {
        config = { ...WG_DEFAULT_CONFIG, ...raw.config }
      }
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

  const driver = new (GuardDriver as unknown as { new (): DriverLike })()

  let link: WgLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guildName: string | null = null
  let raidActive = false
  let recentJoins = 0
  let greeted = 0
  let actioned = 0
  let logs: WgLog[] = []

  const accounts = (): WgAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): WgState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    guildName,
    raidActive,
    recentJoins,
    greeted,
    actioned,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(WG.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('stats', (s) => {
    guildName = s.guildName
    raidActive = s.raidActive
    recentJoins = s.recentJoins
    greeted = s.greeted
    actioned = s.actioned
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  // Apply the loaded config to the driver up front (guild name resolves on connect).
  driver.setConfig(config)

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'welcome',
    nameKey: 'mod.welcome.name',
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
  ipcMain.handle(WG.getState, (): WgState => state())

  ipcMain.handle(WG.setAccount, (_e, id: string | null): WgState => {
    consumer.setAccount(id || null)
    return state()
  })

  ipcMain.handle(WG.connect, async (): Promise<WgState> => {
    await consumer.connect()
    return state()
  })

  ipcMain.handle(WG.disconnect, (): WgState => {
    consumer.disconnect()
    return state()
  })

  ipcMain.handle(WG.setConfig, (_e, patch: Partial<WgConfig>): WgState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    return state()
  })

  ipcMain.handle(WG.testWelcome, async (): Promise<WgState> => {
    try {
      await driver.testWelcome()
    } catch (err) {
      logs = [{ level: 'error', text: (err as Error).message, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
      flog.error((err as Error).message)
      push()
    }
    return state()
  })

  ipcMain.handle(WG.resetRaid, (): WgState => {
    driver.resetRaid()
    return state()
  })

  ipcMain.handle(WG.clearLogs, (): WgState => {
    logs = []
    return state()
  })

  flog.info('module Accueil & anti-raid prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(WG.getState)
    ipcMain.removeHandler(WG.setAccount)
    ipcMain.removeHandler(WG.connect)
    ipcMain.removeHandler(WG.disconnect)
    ipcMain.removeHandler(WG.setConfig)
    ipcMain.removeHandler(WG.testWelcome)
    ipcMain.removeHandler(WG.resetRaid)
    ipcMain.removeHandler(WG.clearLogs)
  }
}
