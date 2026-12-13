import { BrowserWindow, ipcMain } from 'electron'
import { GW, GW_DEFAULT_CONFIG, GW_DELAY_CEIL, GW_DELAY_FLOOR, type GwAccountRef, type GwConfig, type GwEntry, type GwLink, type GwLog, type GwState } from '@shared/giveaway'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

function sanitizeConfig(c: GwConfig): GwConfig {
  const next = { ...c }
  next.keywords = cleanList(c.keywords, false)
  next.blacklist = cleanList(c.blacklist, false)
  next.guildIds = cleanList(c.guildIds, true)
  next.channelIds = cleanList(c.channelIds, true)
  next.botsOnly = c.botsOnly !== false
  next.requireButton = c.requireButton !== false
  next.reactFallback = c.reactFallback === true
  next.minDelay = Math.max(GW_DELAY_FLOOR, Math.min(GW_DELAY_CEIL, Number(c.minDelay) || GW_DELAY_FLOOR))
  next.maxDelay = Math.max(next.minDelay, Math.min(GW_DELAY_CEIL, Number(c.maxDelay) || next.minDelay))
  return next
}

interface Activity {
  joined: number
  skipped: number
  entries: GwEntry[]
}

export function setupGiveaway(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own giveaway settings and activity.
  const store = createPerAccountStore<GwConfig>({
    module: 'giveaway',
    defaults: { ...GW_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })

  // Live activity counters, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { joined: 0, skipped: 0, entries: [] }
    let a = activity.get(id)
    if (!a) {
      a = { joined: 0, skipped: 0, entries: [] }
      activity.set(id, a)
    }
    return a
  }

  const driver = new (GiveawayDriver as unknown as { new (): DriverLike })()

  let link: GwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: GwLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): GwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  // Push the current account's config + enabled into the driver.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  const state = (): GwState => {
    const id = currentId()
    const a = actFor(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      joined: a.joined,
      skipped: a.skipped,
      entries: a.entries,
      logs
    }
  }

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
    const a = actFor(currentId())
    a.joined += 1
    a.entries = [e, ...a.entries].slice(0, MAX_ENTRIES)
    push()
  })
  driver.on('skipped', () => {
    actFor(currentId()).skipped += 1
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
    getActivity: () => ({ count: actFor(currentId()).joined, labelKey: 'sbact.joined' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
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
      store.setEnabled(currentId(), on)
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(GW.disconnect, (): GwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(GW.setEnabled, (_e, on: boolean): GwState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(GW.setConfig, (_e, patch: Partial<GwConfig>): GwState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    push()
    return state()
  })
  ipcMain.handle(GW.reset, (): GwState => {
    const a = actFor(currentId())
    a.joined = 0
    a.skipped = 0
    a.entries = []
    push()
    return state()
  })
  ipcMain.handle(GW.clearLog, (): GwState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Giveaway Joiner prêt (config par compte)')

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
