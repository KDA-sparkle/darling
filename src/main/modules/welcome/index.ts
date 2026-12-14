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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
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

  const logsByAcct = new Map<string, WgLog[]>()
  const logsFor = (id: string | null): WgLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): WgAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const state = (): WgState => {
    const id = currentId()
    const s = statsFor(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as WgLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      guildName: s.guildName,
      raidActive: s.raidActive,
      recentJoins: s.recentJoins,
      greeted: s.greeted,
      actioned: s.actioned,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(WG.event, state())
  }

  // Build a fresh anti-raid driver bound to ONE account; listeners keyed by id
  // so every running account keeps its own stats and its own log tail.
  const createDriver = (id: string): DriverLike => {
    const d = new (GuardDriver as unknown as { new (): DriverLike })()
    d.on('stats', (s) => {
      const st = statsFor(id)
      st.guildName = s.guildName
      st.raidActive = s.raidActive
      st.recentJoins = s.recentJoins
      st.greeted = s.greeted
      st.actioned = s.actioned
      multi.refresh()
      sendIfSelected(id)
    })
    d.on('log', (l) => {
      const next = [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS)
      logsByAcct.set(id, next)
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return d
  }

  // Shared connections: run the watcher on every enabled account at once through
  // the hub, and appear as an on/off script in the Selfbot panel.
  const multi = makeMultiConsumer<WgConfig>({
    id: 'welcome',
    nameKey: 'mod.welcome.name',
    store,
    createDriver,
    onAttach: (id, d) => (d as DriverLike).setConfig(store.getConfig(id)),
    getActivity: (id) => ({ count: statsFor(id).greeted, labelKey: 'sbact.greeted' }),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(WG.getState, (): WgState => state())

  ipcMain.handle(WG.setAccount, (_e, id: string | null): WgState => {
    store.setCurrentAccountId(id || null)
    return state()
  })

  ipcMain.handle(WG.connect, async (): Promise<WgState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })

  ipcMain.handle(WG.disconnect, (): WgState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })

  ipcMain.handle(WG.setConfig, (_e, patch: Partial<WgConfig>): WgState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    return state()
  })

  ipcMain.handle(WG.testWelcome, async (): Promise<WgState> => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (!d) return state()
    try {
      await d.testWelcome()
    } catch (err) {
      const next = [{ level: 'error', text: (err as Error).message, at: Date.now() }, ...logsFor(id)].slice(0, MAX_LOGS)
      logsByAcct.set(id as string, next)
      flog.error((err as Error).message)
      push()
    }
    return state()
  })

  ipcMain.handle(WG.resetRaid, (): WgState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.resetRaid()
    return state()
  })

  ipcMain.handle(WG.clearLogs, (): WgState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  // Auto-resume every account whose welcome watcher was left enabled.
  void multi.resumeSaved()

  flog.info('module Accueil & anti-raid prêt (config par compte, multi-comptes)')

  return () => {
    try {
      multi.dispose()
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
