import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { TST, type TstAccountRef, type TstConfig, type TstLink, type TstRule, type TstState, type TstStatus } from '@shared/timedstatus'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import TimedStatusDriver from './rotate.js'

const flog = moduleLog('timedstatus')
const MAX_LOGS = 60
const VALID_STATUS: TstStatus[] = ['online', 'idle', 'dnd', 'invisible']
const HHMM_RE = /^(\d{1,2}):(\d{2})$/

const DEFAULT_CONFIG: TstConfig = { enabled: true, fallback: 'online', rules: [] }

interface StatusEvent {
  link: TstLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  disconnect(): void
  setConfig(patch: Partial<TstConfig>): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'applied', cb: (s: TstStatus) => void): void
}

function validRule(start: string, end: string, status: string): boolean {
  return HHMM_RE.test(String(start)) && HHMM_RE.test(String(end)) && VALID_STATUS.includes(status as TstStatus)
}

export function setupTimedStatus(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'timedstatus')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: TstConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.rules)) config.rules = []
        if (!VALID_STATUS.includes(config.fallback)) config.fallback = 'online'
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

  const driver = new (TimedStatusDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: TstLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let currentStatus: TstStatus | null = null
  let logs: TstState['logs'] = []

  const accounts = (): TstAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TstState => ({ link, tag, error, accountId, accounts: accounts(), config, currentStatus, logs })

  const push = (): void => {
    getWindow()?.webContents.send(TST.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'offline') currentStatus = null
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('applied', (s) => {
    currentStatus = s
    push()
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'timedstatus',
    nameKey: 'mod.timedstatus.name',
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
      if (l === 'offline') currentStatus = null
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    // Panel toggle on = connect AND rotate; off = stop + disconnect.
    onActiveChange: (on) => {
      config = { ...config, enabled: on }
      driver.setConfig(config)
      save()
      push()
    }
  })

  ipcMain.handle(TST.getState, (): TstState => state())
  ipcMain.handle(TST.setAccount, (_e, id: string | null): TstState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(TST.setConfig, (_e, patch: Partial<TstConfig>): TstState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.rules)) config.rules = []
    if (!VALID_STATUS.includes(config.fallback)) config.fallback = 'online'
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(TST.connect, async (): Promise<TstState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(TST.disconnect, (): TstState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(TST.addRule, (_e, rule: Omit<TstRule, 'id'>): TstState => {
    const start = String(rule?.start || '')
    const end = String(rule?.end || '')
    const status = String(rule?.status || '')
    if (validRule(start, end, status)) {
      const full: TstRule = { id: randomUUID(), start, end, status: status as TstStatus }
      config = { ...config, rules: [...config.rules, full] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(TST.removeRule, (_e, id: string): TstState => {
    config = { ...config, rules: config.rules.filter((r) => r.id !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(TST.clearLog, (): TstState => {
    logs = []
    return state()
  })

  flog.info('module Timed Status prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TST.getState)
    ipcMain.removeHandler(TST.setAccount)
    ipcMain.removeHandler(TST.setConfig)
    ipcMain.removeHandler(TST.connect)
    ipcMain.removeHandler(TST.disconnect)
    ipcMain.removeHandler(TST.addRule)
    ipcMain.removeHandler(TST.removeRule)
    ipcMain.removeHandler(TST.clearLog)
  }
}
