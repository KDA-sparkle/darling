import { BrowserWindow, ipcMain } from 'electron'
import {
  WG,
  WG_DEFAULT_CONFIG,
  type WgAccountRef,
  type WgConfig,
  type WgLink,
  type WgLog,
  type WgState
} from '@shared/welcome'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import GuardDriver from './guard.js'

const flog = moduleLog('welcome')
const MAX_LOGS = 80

interface StatusEvent {
  link: WgLink
  tag: string | null
  error: string | null
}
interface StatsEvent {
  guildName: string | null
  raidActive: boolean
  recentJoins: number
  greeted: number
  actioned: number
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: WgConfig): void
  testWelcome(): Promise<void>
  resetRaid(): void
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'stats', cb: (s: StatsEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

interface Stats {
  guildName: string | null
  raidActive: boolean
  recentJoins: number
  greeted: number
  actioned: number
}
const ZERO_STATS: Stats = { guildName: null, raidActive: false, recentJoins: 0, greeted: 0, actioned: 0 }

export function setupWelcome(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + live stats (hub rework, Option B).
  const store = createPerAccountStore<WgConfig>({
    module: 'welcome',
    defaults: { ...WG_DEFAULT_CONFIG }
  })

  const statsMap = new Map<string, Stats>()
  const statsFor = (id: string | null): Stats => {
    if (!id) return { ...ZERO_STATS }
    let s = statsMap.get(id)
    if (!s) {
      s = { ...ZERO_STATS }
      statsMap.set(id, s)
    }
    return s
  }

  const driver = new (GuardDriver as unknown as { new (): DriverLike })()

  let link: WgLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: WgLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): WgAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    driver.setConfig(store.getConfig(currentId()))
  }

  const state = (): WgState => {
    const id = currentId()
    const s = statsFor(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      guildName: s.guildName,
      raidActive: s.raidActive,
      recentJoins: s.recentJoins,
      greeted: s.greeted,
      actioned: s.actioned,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(WG.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('stats', (s) => {
    const st = statsFor(currentId())
    st.guildName = s.guildName
    st.raidActive = s.raidActive
    st.recentJoins = s.recentJoins
    st.greeted = s.greeted
    st.actioned = s.actioned
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  // Apply the loaded config to the driver up front (guild name resolves on connect).
  applyToDriver()

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'welcome',
    nameKey: 'mod.welcome.name',
    getActivity: () => ({ count: statsFor(currentId()).greeted, labelKey: 'sbact.greeted' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      applyToDriver()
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
  ipcMain.handle(WG.getState, (): WgState => state())

  ipcMain.handle(WG.setAccount, (_e, id: string | null): WgState => {
    consumer.setAccount(id || null)
    return state()
  })

  ipcMain.handle(WG.connect, async (): Promise<WgState> => {
    await consumer.connect()
    return state()
  })

  ipcMain.handle(WG.disconnect, (): WgState => {
    consumer.disconnect()
    return state()
  })

  ipcMain.handle(WG.setConfig, (_e, patch: Partial<WgConfig>): WgState => {
    store.patchConfig(currentId(), patch || {})
    applyToDriver()
    return state()
  })

  ipcMain.handle(WG.testWelcome, async (): Promise<WgState> => {
    try {
      await driver.testWelcome()
    } catch (err) {
      logs = [{ level: 'error', text: (err as Error).message, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
      flog.error((err as Error).message)
      push()
    }
    return state()
  })

  ipcMain.handle(WG.resetRaid, (): WgState => {
    driver.resetRaid()
    return state()
  })

  ipcMain.handle(WG.clearLogs, (): WgState => {
    logs = []
    return state()
  })

  flog.info('module Accueil & anti-raid prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(WG.getState)
    ipcMain.removeHandler(WG.setAccount)
    ipcMain.removeHandler(WG.connect)
    ipcMain.removeHandler(WG.disconnect)
    ipcMain.removeHandler(WG.setConfig)
    ipcMain.removeHandler(WG.testWelcome)
    ipcMain.removeHandler(WG.resetRaid)
    ipcMain.removeHandler(WG.clearLogs)
  }
}
