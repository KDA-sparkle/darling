import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { UW, UW_DEFAULT_CONFIG, type UwAccountRef, type UwConfig, type UwCounts, type UwLink, type UwLog, type UwState } from '@shared/uwufarm'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import UwuFarmDriver from './uwufarm.js'

const flog = moduleLog('uwufarm')
const MAX_LOGS = 80

interface StatusEvent {
  link: UwLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: UwConfig): void
  setEnabled(on: boolean): void
  resume(): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: UwLog) => void): void
  on(event: 'count', cb: (k: keyof UwCounts) => void): void
  on(event: 'paused', cb: (p: boolean) => void): void
  on(event: 'startedAt', cb: (at: number) => void): void
}

export function setupUwuFarm(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'uwufarm')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: UwConfig = { ...UW_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...UW_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (UwuFarmDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: UwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let paused = false
  let counts: UwCounts = { hunt: 0, battle: 0, daily: 0, sell: 0 }
  let startedAt: number | null = null
  let logs: UwLog[] = []

  const accounts = (): UwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UwState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    paused,
    config,
    counts,
    startedAt,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(UW.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('count', (k) => {
    counts = { ...counts, [k]: counts[k] + 1 }
    push()
  })
  driver.on('paused', (p) => {
    paused = p
    push()
  })
  driver.on('startedAt', (at) => {
    startedAt = at
    push()
  })
  driver.on('log', (l) => {
    logs = [l, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn' || l.level === 'captcha') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'uwufarm',
    nameKey: 'mod.uwufarm.name',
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
    onActiveChange: (on) => {
      enabled = on
      if (!on) {
        paused = false
        startedAt = null
        counts = { hunt: 0, battle: 0, daily: 0, sell: 0 }
      }
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(UW.getState, (): UwState => state())
  ipcMain.handle(UW.setAccount, (_e, id: string | null): UwState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(UW.connect, async (): Promise<UwState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(UW.disconnect, (): UwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(UW.setEnabled, (_e, on: boolean): UwState => {
    enabled = !!on
    if (!on) {
      paused = false
      startedAt = null
      counts = { hunt: 0, battle: 0, daily: 0, sell: 0 }
    }
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(UW.setConfig, (_e, patch: Partial<UwConfig>): UwState => {
    config = { ...config, ...(patch || {}) }
    if (patch && typeof patch.channelId === 'string') config.channelId = patch.channelId.replace(/\D/g, '')
    save()
    driver.setConfig(config)
    // Restart loops if running so new timings/toggles take effect.
    if (enabled && link === 'online') {
      driver.setEnabled(false)
      driver.setEnabled(true)
    }
    push()
    return state()
  })
  ipcMain.handle(UW.resume, (): UwState => {
    driver.resume()
    return state()
  })
  ipcMain.handle(UW.clearLog, (): UwState => {
    logs = []
    push()
    return state()
  })

  flog.info('module UwU Farm prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    for (const ch of Object.values(UW)) {
      if (ch !== UW.event) ipcMain.removeHandler(ch)
    }
  }
}
