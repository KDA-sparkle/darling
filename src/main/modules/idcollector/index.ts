import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { IDC, IDC_DEFAULT_CONFIG, type IdcAccountRef, type IdcConfig, type IdcCounts, type IdcLink, type IdcLog, type IdcStat, type IdcState } from '@shared/idcollector'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import IdCollectorDriver from './idcollector.js'

const flog = moduleLog('idcollector')
const MAX_LOGS = 60
const MAX_RECENT = 25
const HOUR = 3600 * 1000
const DAY = 24 * HOUR

interface StatusEvent {
  link: IdcLink
  tag: string | null
  error: string | null
}
interface Hit {
  id: string
  source: IdcStat['source']
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: IdcConfig): void
  setEnabled(on: boolean): void
  seedIds(ids: string[]): void
  resetIds(): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: IdcLog) => void): void
  on(event: 'hit', cb: (h: Hit) => void): void
}

export function setupIdCollector(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'idcollector')
  const file = join(dir, 'config.json')
  const idsFile = join(dir, 'ids.json')
  const exportDir = join(app.getPath('downloads'), 'Darling Dumps', 'ids')

  let accountId: string | null = null
  let enabled = false
  let config: IdcConfig = { ...IDC_DEFAULT_CONFIG }
  let records: IdcStat[] = []
  let lastExport: string | null = null

  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...IDC_DEFAULT_CONFIG, ...raw.config }
      if (typeof raw.lastExport === 'string') lastExport = raw.lastExport
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  try {
    if (existsSync(idsFile)) {
      const raw = JSON.parse(readFileSync(idsFile, 'utf8'))
      if (Array.isArray(raw)) records = raw.filter((r) => r && typeof r.id === 'string')
    }
  } catch (err) {
    flog.warn(`ids illisibles : ${(err as Error).message}`)
  }

  const saveConfig = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config, lastExport }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const saveIds = (): void => {
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      try {
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
        writeFileSync(idsFile, JSON.stringify(records), 'utf8')
      } catch (err) {
        flog.error(`sauvegarde ids échouée : ${(err as Error).message}`)
      }
    }, 1500)
  }

  const driver = new (IdCollectorDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
  driver.setEnabled(enabled)
  driver.seedIds(records.map((r) => r.id))

  let link: IdcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: IdcLog[] = []

  const accounts = (): IdcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const counts = (): IdcCounts => {
    let messages = 0
    let mentions = 0
    let joins = 0
    for (const r of records) {
      if (r.source === 'message') messages += 1
      else if (r.source === 'mention') mentions += 1
      else if (r.source === 'join') joins += 1
    }
    return { total: records.length, messages, mentions, joins }
  }

  const state = (): IdcState => {
    const now = Date.now()
    const startOfDay = new Date().setHours(0, 0, 0, 0)
    let todayTotal = 0
    let lastHour = 0
    for (const r of records) {
      if (r.at >= startOfDay) todayTotal += 1
      if (r.at > now - HOUR) lastHour += 1
    }
    return {
      link,
      tag,
      error,
      accountId,
      accounts: accounts(),
      enabled,
      config,
      counts: counts(),
      todayTotal,
      lastHour,
      recent: records.slice(-MAX_RECENT).reverse(),
      lastExport,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(IDC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('hit', (h) => {
    records.push({ id: h.id, at: h.at, source: h.source })
    saveIds()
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
    id: 'idcollector',
    nameKey: 'mod.idcollector.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      saveConfig()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    onActiveChange: (on) => {
      enabled = on
      saveConfig()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(IDC.getState, (): IdcState => state())
  ipcMain.handle(IDC.setAccount, (_e, id: string | null): IdcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(IDC.connect, async (): Promise<IdcState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(IDC.disconnect, (): IdcState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(IDC.setEnabled, (_e, on: boolean): IdcState => {
    enabled = !!on
    saveConfig()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(IDC.setConfig, (_e, patch: Partial<IdcConfig>): IdcState => {
    config = { ...config, ...(patch || {}) }
    if (patch && typeof patch.guildId === 'string') config.guildId = patch.guildId.replace(/\D/g, '')
    saveConfig()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(IDC.export, (): IdcState => {
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const path = join(exportDir, `user_ids ${stamp}.txt`)
      writeFileSync(path, records.map((r) => r.id).join('\n') + (records.length ? '\n' : ''), 'utf8')
      lastExport = path
      saveConfig()
      flog.info(`export : ${records.length} id(s) → ${path}`)
    } catch (err) {
      flog.error(`export échoué : ${(err as Error).message}`)
    }
    push()
    return state()
  })
  ipcMain.handle(IDC.openFolder, async (): Promise<IdcState> => {
    try {
      if (!existsSync(exportDir)) mkdirSync(exportDir, { recursive: true })
      await shell.openPath(exportDir)
    } catch (err) {
      flog.warn(`ouverture dossier : ${(err as Error).message}`)
    }
    return state()
  })
  ipcMain.handle(IDC.reset, (): IdcState => {
    records = []
    driver.resetIds()
    saveIds()
    saveConfig()
    push()
    return state()
  })
  ipcMain.handle(IDC.clearLog, (): IdcState => {
    logs = []
    push()
    return state()
  })

  flog.info('module ID Collector prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
      try {
        writeFileSync(idsFile, JSON.stringify(records), 'utf8')
      } catch {
        /* noop */
      }
    }
    ipcMain.removeHandler(IDC.getState)
    ipcMain.removeHandler(IDC.setAccount)
    ipcMain.removeHandler(IDC.connect)
    ipcMain.removeHandler(IDC.disconnect)
    ipcMain.removeHandler(IDC.setEnabled)
    ipcMain.removeHandler(IDC.setConfig)
    ipcMain.removeHandler(IDC.export)
    ipcMain.removeHandler(IDC.openFolder)
    ipcMain.removeHandler(IDC.reset)
    ipcMain.removeHandler(IDC.clearLog)
  }
}
