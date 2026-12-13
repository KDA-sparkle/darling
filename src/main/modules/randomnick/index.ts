import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  RN,
  RN_DEFAULT_CONFIG,
  type RnAccountRef,
  type RnConfig,
  type RnGuildRef,
  type RnLink,
  type RnLog,
  type RnState
} from '@shared/randomnick'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import RandomNickDriver from './randomnick.js'

const flog = moduleLog('randomnick')
const MAX_LOGS = 80

interface StatusEvent {
  link: RnLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface RolledEvent {
  nick: string
  guild: string
  ok: boolean
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: RnConfig): void
  setEnabled(on: boolean): void
  roll(): Promise<void>
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: RnGuildRef[]) => void): void
  on(event: 'rolled', cb: (r: RolledEvent) => void): void
}

export function setupRandomNick(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'randomnick')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: RnConfig = { ...RN_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...RN_DEFAULT_CONFIG, ...raw.config }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (RandomNickDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: RnLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: RnGuildRef[] = []
  let lastNick: string | null = null
  let rolledCount = 0
  let logs: RnLog[] = []

  const accounts = (): RnAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): RnState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    guilds,
    enabled,
    config,
    lastNick,
    rolledCount,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(RN.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('rolled', (r) => {
    lastNick = r.nick
    if (r.ok) rolledCount += 1
    logs = [{ nick: r.nick, guild: r.guild, ok: r.ok, at: r.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'randomnick',
    nameKey: 'mod.randomnick.name',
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
    },
    // Panel toggle on = start auto-rotating; off = stop (manual rolls still work).
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(RN.getState, (): RnState => state())
  ipcMain.handle(RN.setAccount, (_e, id: string | null): RnState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(RN.connect, async (): Promise<RnState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(RN.disconnect, (): RnState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(RN.setEnabled, (_e, on: boolean): RnState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(RN.setConfig, (_e, patch: Partial<RnConfig>): RnState => {
    config = { ...config, ...(patch || {}) }
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(RN.rollNow, async (): Promise<RnState> => {
    await driver.roll()
    return state()
  })
  ipcMain.handle(RN.clearLog, (): RnState => {
    logs = []
    rolledCount = 0
    return state()
  })

  flog.info('module Random Nickname prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(RN.getState)
    ipcMain.removeHandler(RN.setAccount)
    ipcMain.removeHandler(RN.connect)
    ipcMain.removeHandler(RN.disconnect)
    ipcMain.removeHandler(RN.setEnabled)
    ipcMain.removeHandler(RN.setConfig)
    ipcMain.removeHandler(RN.rollNow)
    ipcMain.removeHandler(RN.clearLog)
  }
}
