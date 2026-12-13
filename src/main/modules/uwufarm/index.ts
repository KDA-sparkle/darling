import { BrowserWindow, ipcMain } from 'electron'
import { UW, UW_DEFAULT_CONFIG, type UwAccountRef, type UwConfig, type UwCounts, type UwLink, type UwLog, type UwState } from '@shared/uwufarm'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

const ZERO_COUNTS = (): UwCounts => ({ hunt: 0, battle: 0, daily: 0, sell: 0 })

function sanitizeConfig(c: UwConfig): UwConfig {
  const next = { ...c }
  if (typeof next.channelId === 'string') next.channelId = next.channelId.replace(/\D/g, '')
  return next
}

export function setupUwuFarm(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // farm channel, toggles and timings, plus its own counters.
  const store = createPerAccountStore<UwConfig>({
    module: 'uwufarm',
    defaults: { ...UW_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Farm counters, kept per account in memory (reset on restart / when off).
  const counts = new Map<string, UwCounts>()
  const countsFor = (id: string | null): UwCounts => (id ? (counts.get(id) ?? ZERO_COUNTS()) : ZERO_COUNTS())

  const driver = new (UwuFarmDriver as unknown as { new (): DriverLike })()
  // Load the current account's config + on/off into the driver.
  // Only called while the driver holds no client (startup, account switch),
  // so it never starts a loop by itself.
  const applyToDriver = (): void => {
    const id = currentId()
    driver.setConfig(store.getConfig(id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  let link: UwLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let paused = false
  let startedAt: number | null = null
  let logs: UwLog[] = []

  const accounts = (): UwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UwState => ({
    link,
    tag,
    error,
    accountId: currentId(),
    accounts: accounts(),
    enabled: store.getEnabled(currentId()),
    paused,
    config: store.getConfig(currentId()),
    counts: countsFor(currentId()),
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
    const id = currentId()
    if (id) {
      const c = countsFor(id)
      counts.set(id, { ...c, [k]: c[k] + 1 })
    }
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
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      paused = false
      startedAt = null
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
      if (!on) {
        paused = false
        startedAt = null
        const id = currentId()
        if (id) counts.delete(id)
      }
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(UW.disconnect, (): UwState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(UW.setEnabled, (_e, on: boolean): UwState => {
    store.setEnabled(currentId(), !!on)
    if (!on) {
      paused = false
      startedAt = null
      const id = currentId()
      if (id) counts.delete(id)
    }
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(UW.setConfig, (_e, patch: Partial<UwConfig>): UwState => {
    driver.setConfig(store.patchConfig(currentId(), patch || {}))
    // Restart loops if running so new timings/toggles take effect.
    if (store.getEnabled(currentId()) && link === 'online') {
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

  flog.info('module UwU Farm prêt (config par compte)')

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
