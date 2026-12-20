import { BrowserWindow, ipcMain } from 'electron'
import { UW, UW_DEFAULT_CONFIG, type UwAccountRef, type UwConfig, type UwCounts, type UwLink, type UwLog, type UwState } from '@shared/uwufarm'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // Farm counters + live run state + logs, kept per account in memory, so each
  // enabled account farms on its own login at once (hub rework, Phase 3).
  const counts = new Map<string, UwCounts>()
  const countsFor = (id: string | null): UwCounts => (id ? (counts.get(id) ?? ZERO_COUNTS()) : ZERO_COUNTS())
  const pausedByAcct = new Map<string, boolean>()
  const pausedFor = (id: string | null): boolean => (id ? pausedByAcct.get(id) === true : false)
  const startedByAcct = new Map<string, number | null>()
  const startedFor = (id: string | null): number | null => (id ? startedByAcct.get(id) ?? null : null)
  const logsByAcct = new Map<string, UwLog[]>()
  const logsFor = (id: string | null): UwLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): UwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UwState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as UwLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: id ? multi.isActiveFor(id) : false,
      paused: pausedFor(id),
      config: store.getConfig(id),
      counts: countsFor(id),
      startedAt: startedFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(UW.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (UwuFarmDriver as unknown as { new (): DriverLike })()
    driver.on('count', (k) => {
      const c = countsFor(id)
      counts.set(id, { ...c, [k]: c[k] + 1 })
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('paused', (p) => {
      pausedByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('startedAt', (at) => {
      startedByAcct.set(id, at)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn' || l.level === 'captcha') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<UwConfig>({
    id: 'uwufarm',
    nameKey: 'mod.uwufarm.name',
    store,
    createDriver,
    // Connecting an account starts its farm: load its config and arm the loop.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig(store.getConfig(id))
      ;(driver as DriverLike).setEnabled(true)
    },
    onActiveChange: (id, _driver, on) => {
      if (!on) {
        pausedByAcct.delete(id)
        startedByAcct.delete(id)
        counts.delete(id)
      }
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => {
      const c = countsFor(id)
      return { count: c.hunt + c.battle + c.daily + c.sell, labelKey: 'sbact.farmed' }
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(UW.getState, (): UwState => state())
  ipcMain.handle(UW.setAccount, (_e, id: string | null): UwState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(UW.connect, async (): Promise<UwState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(UW.disconnect, (): UwState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(UW.setEnabled, async (_e, on: boolean): Promise<UwState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(UW.setConfig, (_e, patch: Partial<UwConfig>): UwState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    const d = multi.driverFor(id) as DriverLike | null
    if (d) {
      d.setConfig(next)
      // Restart loops so new timings/toggles take effect.
      d.setEnabled(false)
      d.setEnabled(true)
    }
    push()
    return state()
  })
  ipcMain.handle(UW.resume, (): UwState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.resume()
    return state()
  })
  ipcMain.handle(UW.clearLog, (): UwState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module UwU Farm prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('uwufarm', {
    fields: [
      { kind: 'text', key: 'channelId', label: 'ID du salon des commandes', labelEn: 'Commands channel ID', max: 25, placeholder: '123456789012345678' },
      { kind: 'toggle', key: 'hunt', label: 'Hunt', labelEn: 'Hunt' },
      { kind: 'toggle', key: 'battle', label: 'Battle', labelEn: 'Battle' },
      { kind: 'toggle', key: 'daily', label: 'Daily', labelEn: 'Daily' },
      { kind: 'toggle', key: 'sell', label: 'Vendre tout', labelEn: 'Sell all' },
      { kind: 'number', key: 'huntLo', label: 'Hunt : délai min (s)', labelEn: 'Hunt: min delay (s)', min: 16, max: 3600, step: 1 },
      { kind: 'number', key: 'huntHi', label: 'Hunt : délai max (s)', labelEn: 'Hunt: max delay (s)', min: 16, max: 3600, step: 1 },
      { kind: 'number', key: 'battleLo', label: 'Battle : délai min (s)', labelEn: 'Battle: min delay (s)', min: 16, max: 3600, step: 1 },
      { kind: 'number', key: 'battleHi', label: 'Battle : délai max (s)', labelEn: 'Battle: max delay (s)', min: 16, max: 3600, step: 1 },
      { kind: 'number', key: 'sellEveryMin', label: 'Vendre toutes les (min)', labelEn: 'Sell every (min)', min: 1, max: 1440, step: 1 },
      { kind: 'toggle', key: 'prefixSpace', label: 'Écrire « owo hunt » (sinon « owoh »)', labelEn: 'Type \'owo hunt\' (else \'owoh\')' },
      { kind: 'toggle', key: 'pingOnCaptcha', label: 'Me mentionner en cas de captcha', labelEn: 'Ping me on a captcha' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      const next = store.patchConfig(accountId, { [key]: value } as Partial<UwConfig>)
      const d = multi.driverFor(accountId) as DriverLike | null
      if (d) {
        d.setConfig(next)
        // Same as the page: restart the loops so new timings apply.
        d.setEnabled(false)
        d.setEnabled(true)
      }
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
    for (const ch of Object.values(UW)) {
      if (ch !== UW.event) ipcMain.removeHandler(ch)
    }
  }
}
