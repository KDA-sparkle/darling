import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { MW, MW_DEFAULT_CONFIG, MW_MAX_CAP, type MwAccountRef, type MwConfig, type MwLink, type MwLog, type MwProgress, type MwState } from '@shared/msgwiper'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import MsgWiperDriver from './msgwiper.js'

const flog = moduleLog('msgwiper')
const MAX_LOGS = 80

interface StatusEvent {
  link: MwLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: MwConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: MwLog) => void): void
  on(event: 'progress', cb: (p: MwProgress) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function cleanIds(arr: unknown): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const raw of arr) {
    const s = String(raw ?? '').replace(/\D/g, '')
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 200)
}

function cleanDate(s: unknown): string {
  const v = String(s ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''
}

export function setupMsgWiper(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'msgwiper')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let config: MwConfig = { ...MW_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (raw.config && typeof raw.config === 'object') config = { ...MW_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (MsgWiperDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: MwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let progress: MwProgress = { running: false, scanned: 0, deleted: 0, failed: 0, channelsDone: 0, channelsTotal: 0 }
  let logs: MwLog[] = []

  const accounts = (): MwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): MwState => ({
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
    getWindow()?.webContents.send(MW.event, state())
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
    id: 'msgwiper',
    nameKey: 'mod.msgwiper.name',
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
  ipcMain.handle(MW.getState, (): MwState => state())
  ipcMain.handle(MW.setAccount, (_e, id: string | null): MwState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(MW.connect, async (): Promise<MwState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(MW.disconnect, (): MwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(MW.setConfig, (_e, patch: Partial<MwConfig>): MwState => {
    const next = { ...config, ...(patch || {}) }
    if (patch && 'targetId' in patch) next.targetId = String(patch.targetId ?? '').replace(/\D/g, '')
    if (patch && 'whitelist' in patch) next.whitelist = cleanIds(patch.whitelist)
    if (patch && 'beforeDate' in patch) next.beforeDate = cleanDate(patch.beforeDate)
    if (patch && 'afterDate' in patch) next.afterDate = cleanDate(patch.afterDate)
    if (next.scope !== 'channel' && next.scope !== 'server' && next.scope !== 'dms') next.scope = 'channel'
    next.maxDeletes = Math.max(1, Math.min(MW_MAX_CAP, Number(next.maxDeletes) || 1))
    config = next
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(MW.run, async (): Promise<MwState> => {
    void driver.run()
    return state()
  })
  ipcMain.handle(MW.stop, (): MwState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(MW.clearLog, (): MwState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Message Wiper prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(MW.getState)
    ipcMain.removeHandler(MW.setAccount)
    ipcMain.removeHandler(MW.connect)
    ipcMain.removeHandler(MW.disconnect)
    ipcMain.removeHandler(MW.setConfig)
    ipcMain.removeHandler(MW.run)
    ipcMain.removeHandler(MW.stop)
    ipcMain.removeHandler(MW.clearLog)
  }
}
