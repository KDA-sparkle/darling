import { BrowserWindow, ipcMain } from 'electron'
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
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

interface Activity {
  count: number
  lastNick: string | null
  logs: RnLog[]
}

export function setupRandomNick(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // nickname pool, target server and rotation timing.
  const store = createPerAccountStore<RnConfig>({
    module: 'randomnick',
    defaults: { ...RN_DEFAULT_CONFIG }
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Activity, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const fresh = (): Activity => ({ count: 0, lastNick: null, logs: [] })
  const actFor = (id: string | null): Activity => {
    if (!id) return fresh()
    let a = activity.get(id)
    if (!a) {
      a = fresh()
      activity.set(id, a)
    }
    return a
  }

  const driver = new (RandomNickDriver as unknown as { new (): DriverLike })()
  // Load the current account's config + on/off into the driver.
  // Only called while the driver holds no client (startup, account switch),
  // so it never starts a loop by itself.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  let link: RnLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: RnGuildRef[] = []

  const accounts = (): RnAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): RnState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    guilds,
    enabled: store.getEnabled(currentId()),
    config: store.getConfig(currentId()),
    lastNick: actFor(currentId()).lastNick,
    rolledCount: actFor(currentId()).count,
    logs: actFor(currentId()).logs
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
    const a = actFor(currentId())
    a.lastNick = r.nick
    if (r.ok) a.count += 1
    a.logs = [{ nick: r.nick, guild: r.guild, ok: r.ok, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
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
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      guilds = []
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
    // Panel toggle on = start auto-rotating; off = stop (manual rolls still work).
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(RN.disconnect, (): RnState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(RN.setEnabled, (_e, on: boolean): RnState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(RN.setConfig, (_e, patch: Partial<RnConfig>): RnState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    push()
    return state()
  })
  ipcMain.handle(RN.rollNow, async (): Promise<RnState> => {
    await driver.roll()
    return state()
  })
  ipcMain.handle(RN.clearLog, (): RnState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    return state()
  })

  flog.info('module Random Nickname prêt (config par compte)')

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
