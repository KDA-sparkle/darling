import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { GW, GW_DEFAULT_CONFIG, GW_DELAY_CEIL, GW_DELAY_FLOOR, type GwAccountRef, type GwConfig, type GwEntry, type GwLink, type GwLog, type GwState } from '@shared/giveaway'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import GiveawayDriver from './giveaway.js'

const flog = moduleLog('giveaway')
const MAX_LOGS = 80
const MAX_ENTRIES = 50

interface StatusEvent {
  link: GwLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: GwConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: GwLog) => void): void
  on(event: 'joined', cb: (e: GwEntry) => void): void
  on(event: 'skipped', cb: () => void): void
}

function cleanList(arr: unknown, numeric: boolean): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const raw of arr) {
    let s = String(raw ?? '').trim()
    if (numeric) s = s.replace(/\D/g, '')
    else s = s.toLowerCase()
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 200)
}

export function setupGiveaway(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'giveaway')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: GwConfig = { ...GW_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') config = { ...GW_DEFAULT_CONFIG, ...raw.config }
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

  const driver = new (GiveawayDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)
  driver.setEnabled(enabled)

  let link: GwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let joined = 0
  let skipped = 0
  let entries: GwEntry[] = []
  let logs: GwLog[] = []

  const accounts = (): GwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GwState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    joined,
    skipped,
    entries,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(GW.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('joined', (e) => {
    joined += 1
    entries = [e, ...entries].slice(0, MAX_ENTRIES)
    push()
  })
  driver.on('skipped', () => {
    skipped += 1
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
    id: 'giveaway',
    nameKey: 'mod.giveaway.name',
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
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(GW.getState, (): GwState => state())
  ipcMain.handle(GW.setAccount, (_e, id: string | null): GwState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(GW.connect, async (): Promise<GwState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(GW.disconnect, (): GwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(GW.setEnabled, (_e, on: boolean): GwState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(GW.setConfig, (_e, patch: Partial<GwConfig>): GwState => {
    const next = { ...config, ...(patch || {}) }
    if (patch && 'keywords' in patch) next.keywords = cleanList(patch.keywords, false)
    if (patch && 'blacklist' in patch) next.blacklist = cleanList(patch.blacklist, false)
    if (patch && 'guildIds' in patch) next.guildIds = cleanList(patch.guildIds, true)
    if (patch && 'channelIds' in patch) next.channelIds = cleanList(patch.channelIds, true)
    next.minDelay = Math.max(GW_DELAY_FLOOR, Math.min(GW_DELAY_CEIL, Number(next.minDelay) || GW_DELAY_FLOOR))
    next.maxDelay = Math.max(next.minDelay, Math.min(GW_DELAY_CEIL, Number(next.maxDelay) || next.minDelay))
    config = next
    save()
    driver.setConfig(config)
    push()
    return state()
  })
  ipcMain.handle(GW.reset, (): GwState => {
    joined = 0
    skipped = 0
    entries = []
    push()
    return state()
  })
  ipcMain.handle(GW.clearLog, (): GwState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Giveaway Joiner prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GW.getState)
    ipcMain.removeHandler(GW.setAccount)
    ipcMain.removeHandler(GW.connect)
    ipcMain.removeHandler(GW.disconnect)
    ipcMain.removeHandler(GW.setEnabled)
    ipcMain.removeHandler(GW.setConfig)
    ipcMain.removeHandler(GW.reset)
    ipcMain.removeHandler(GW.clearLog)
  }
}
