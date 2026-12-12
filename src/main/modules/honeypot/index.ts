import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { HP, type HpAccountRef, type HpConfig, type HpIncident, type HpLink, type HpState } from '@shared/honeypot'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import HoneypotDriver from './trap.js'

const flog = moduleLog('honeypot')
const MAX_LOGS = 60
const MAX_INCIDENTS = 80

const DEFAULT_CONFIG: HpConfig = {
  webhookUrl: '',
  channels: [],
  action: 'log',
  timeoutMinutes: 60,
  whitelistUsers: [],
  whitelistRoles: [],
  ignoreAdmins: true
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<HpConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'incident', cb: (e: HpIncident) => void): void
}

function cleanId(raw: string): string {
  return String(raw || '').replace(/[<@!#&>]/g, '').trim()
}

export function setupHoneypot(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'honeypot')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: HpConfig = { ...DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') {
        config = { ...DEFAULT_CONFIG, ...raw.config }
        if (!Array.isArray(config.channels)) config.channels = []
        if (!Array.isArray(config.whitelistUsers)) config.whitelistUsers = []
        if (!Array.isArray(config.whitelistRoles)) config.whitelistRoles = []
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

  const driver = new (HoneypotDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: HpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let incidents: HpIncident[] = []
  let triggered = 0
  let actioned = 0
  let logs: HpState['logs'] = []

  const accounts = (): HpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): HpState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    config,
    incidents,
    triggered,
    actioned,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(HP.event, state())
  }

  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('incident', (e) => {
    incidents = [e, ...incidents].slice(0, MAX_INCIDENTS)
    triggered += 1
    if (e.ok && e.action !== 'log') actioned += 1
    push()
  })

  const consumer = makeConsumer({
    id: 'honeypot',
    nameKey: 'mod.honeypot.name',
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

  ipcMain.handle(HP.getState, (): HpState => state())
  ipcMain.handle(HP.setAccount, (_e, id: string | null): HpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(HP.setConfig, (_e, patch: Partial<HpConfig>): HpState => {
    config = { ...config, ...(patch || {}) }
    if (!Array.isArray(config.channels)) config.channels = []
    if (!Array.isArray(config.whitelistUsers)) config.whitelistUsers = []
    if (!Array.isArray(config.whitelistRoles)) config.whitelistRoles = []
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(HP.connect, async (): Promise<HpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(HP.disconnect, (): HpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(HP.addChannel, (_e, channelId: string): HpState => {
    const id = cleanId(channelId)
    if (/^\d{5,25}$/.test(id) && !config.channels.includes(id)) {
      config = { ...config, channels: [...config.channels, id] }
      driver.setConfig(config)
      save()
    }
    return state()
  })
  ipcMain.handle(HP.removeChannel, (_e, channelId: string): HpState => {
    const id = String(channelId || '').trim()
    config = { ...config, channels: config.channels.filter((c) => c !== id) }
    driver.setConfig(config)
    save()
    return state()
  })
  ipcMain.handle(HP.test, async () => driver.test())
  ipcMain.handle(HP.clearIncidents, (): HpState => {
    incidents = []
    triggered = 0
    actioned = 0
    return state()
  })
  ipcMain.handle(HP.clearLog, (): HpState => {
    logs = []
    return state()
  })

  flog.info('module Honeypot prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(HP.getState)
    ipcMain.removeHandler(HP.setAccount)
    ipcMain.removeHandler(HP.setConfig)
    ipcMain.removeHandler(HP.connect)
    ipcMain.removeHandler(HP.disconnect)
    ipcMain.removeHandler(HP.addChannel)
    ipcMain.removeHandler(HP.removeChannel)
    ipcMain.removeHandler(HP.test)
    ipcMain.removeHandler(HP.clearIncidents)
    ipcMain.removeHandler(HP.clearLog)
  }
}
