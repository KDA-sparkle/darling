import { BrowserWindow, ipcMain } from 'electron'
import {
  WG,
  WG_DEFAULT_CONFIG, WG_EXAMPLE_MESSAGE_EN,
  type WgAccountRef,
  type WgConfig,
  type WgLink,
  type WgLog,
  type WgState
} from '@shared/welcome'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { readSettings } from '../../store'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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
    // a getter: the example message follows the language until the user saves one
    defaults: {
      ...WG_DEFAULT_CONFIG,
      get welcomeMessage(): string {
        return readSettings().lang === 'en' ? WG_EXAMPLE_MESSAGE_EN : WG_DEFAULT_CONFIG.welcomeMessage
      }
    }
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

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('welcome', {
    fields: [
      { kind: 'text', key: 'guildId', label: 'ID du serveur surveillé', labelEn: 'Watched server ID', max: 25, placeholder: '123456789012345678' },
      { kind: 'toggle', key: 'welcomeEnabled', label: 'Message de bienvenue', labelEn: 'Welcome message' },
      { kind: 'toggle', key: 'welcomeDm', label: 'Envoyer en MP', labelEn: 'Send as a DM' },
      { kind: 'text', key: 'welcomeChannelId', label: 'ID du salon de bienvenue', labelEn: 'Welcome channel ID', max: 25, placeholder: '123456789012345678' },
      { kind: 'text', key: 'welcomeMessage', label: 'Texte de bienvenue ({user}, {username}, {server}, {count})', labelEn: 'Welcome text ({user}, {username}, {server}, {count})', max: 2000, multiline: true },
      { kind: 'toggle', key: 'raidEnabled', label: 'Protection anti-raid', labelEn: 'Anti-raid protection' },
      { kind: 'number', key: 'raidThreshold', label: 'Arrivées pour déclencher', labelEn: 'Joins to trigger', min: 2, max: 100, step: 1 },
      { kind: 'number', key: 'raidWindowSec', label: 'En moins de (s)', labelEn: 'Within (s)', min: 1, max: 600, step: 1 },
      { kind: 'select', key: 'raidAction', label: 'Action pendant un raid', labelEn: 'Action during a raid', options: [{ value: 'alert', label: 'Alerter', labelEn: 'Alert' }, { value: 'kick', label: 'Expulser', labelEn: 'Kick' }, { value: 'ban', label: 'Bannir', labelEn: 'Ban' }] },
      { kind: 'number', key: 'minAccountAgeDays', label: 'Comptes plus jeunes que (jours, 0 = off)', labelEn: 'Accounts younger than (days, 0 = off)', min: 0, max: 3650, step: 1 },
      { kind: 'text', key: 'alertChannelId', label: 'ID du salon d’alerte (vide = journal seulement)', labelEn: 'Alert channel ID (empty = log only)', max: 25, placeholder: '123456789012345678' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<WgConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    stopRemoteSettings()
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
