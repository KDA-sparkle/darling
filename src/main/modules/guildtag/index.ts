import { BrowserWindow, ipcMain } from 'electron'
import { GT, type GtAccountRef, type GtConfig, type GtLink, type GtState } from '@shared/guildtag'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import GuildTagDriver from './tag.js'

const flog = moduleLog('guildtag')
const MAX_LOGS = 60

const DEFAULT_CONFIG: GtConfig = {
  enabled: false,
  intervalSeconds: 3600,
  tags: []
}

function sanitizeConfig(c: GtConfig): GtConfig {
  return {
    ...c,
    enabled: c.enabled === true,
    intervalSeconds: Number(c.intervalSeconds) || DEFAULT_CONFIG.intervalSeconds,
    tags: Array.isArray(c.tags) ? c.tags : []
  }
}

interface StatusEvent {
  link: GtLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  disconnect(): void
  setConfig(patch: Partial<GtConfig>): void
  start(): void
  stop(): void
  applyIndex(i: number): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
  on(event: 'index', cb: (i: number) => void): void
}

export function setupGuildTag(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account rotates its own
  // tags. `config.enabled` stays the source of truth (the driver reads it);
  // the store's enabled flag mirrors it for the hub.
  const store = createPerAccountStore<GtConfig>({
    module: 'guildtag',
    defaults: { ...DEFAULT_CONFIG, tags: [] },
    sanitize: sanitizeConfig
  })
  // config.enabled may only switch an account off: it is kept from old files, so
  // turning an account on stays a user action.
  for (const id of store.accountIds()) {
    if (!store.getConfig(id).enabled) store.setEnabled(id, false)
  }
  const currentId = (): string | null => store.getCurrentAccountId()

  // Running flag, current index and logs kept per account, so several accounts
  // rotate their tag at once (hub rework, Phase 3).
  const runningByAcct = new Map<string, boolean>()
  const indexByAcct = new Map<string, number>()
  const logsByAcct = new Map<string, GtState['logs']>()
  const logsFor = (id: string | null): GtState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): GtAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GtState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as GtLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: { ...store.getConfig(id), enabled: store.getEnabled(id) },
      running: id ? runningByAcct.get(id) === true : false,
      currentIndex: id ? indexByAcct.get(id) ?? 0 : 0,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(GT.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (GuildTagDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('running', (r) => {
      runningByAcct.set(id, r)
      sendIfSelected(id)
    })
    driver.on('index', (i) => {
      indexByAcct.set(id, i)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<GtConfig>({
    id: 'guildtag',
    nameKey: 'mod.guildtag.name',
    store,
    createDriver,
    // config.enabled is the driver's source of truth: keep it true and start the
    // rotation while running.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: true })
      ;(driver as DriverLike).start()
    },
    // stored at the click: a login that fails must not undo it at the next launch
    onChoice: (id, on) => {
      if (on) store.patchConfig(id, { enabled: true })
    },
    onActiveChange: (id, driver, on) => {
      // stopping (quit included) is not stored: the account flag alone decides the resume
      if (on) store.patchConfig(id, { enabled: true })
      ;(driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: on })
      if (on) (driver as DriverLike).start()
      else (driver as DriverLike).stop()
    },
    onDispose: (id) => runningByAcct.set(id, false),
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') runningByAcct.set(id, false)
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(GT.getState, (): GtState => state())
  ipcMain.handle(GT.setAccount, (_e, id: string | null): GtState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(GT.setConfig, async (_e, patch: Partial<GtConfig>): Promise<GtState> => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    if (patch && 'enabled' in patch) {
      await multi.setEnabledFor(id, next.enabled === true)
    } else {
      ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
    }
    return state()
  })
  ipcMain.handle(GT.connect, async (): Promise<GtState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(GT.disconnect, (): GtState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(GT.start, (): GtState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.start()
    return state()
  })
  ipcMain.handle(GT.stop, (): GtState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(GT.applyNow, async (_e, index: number) => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (!d) return { ok: false, error: 'compte-hors-ligne' }
    return d.applyIndex(Number(index) || 0)
  })
  ipcMain.handle(GT.clearLog, (): GtState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Guild Tag Changer prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('guildtag', {
    fields: () => [
      { kind: 'number', key: 'intervalSeconds', label: 'Rotation toutes les (s)', labelEn: 'Rotate every (s)', min: 60, max: 86400, step: 1 }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { intervalSeconds: c.intervalSeconds }
    },
    setValue: (accountId, key, value) => {
      const next = store.patchConfig(accountId, { [key]: value } as Partial<GtConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(next)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('guildtag')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GT.getState)
    ipcMain.removeHandler(GT.setAccount)
    ipcMain.removeHandler(GT.setConfig)
    ipcMain.removeHandler(GT.connect)
    ipcMain.removeHandler(GT.disconnect)
    ipcMain.removeHandler(GT.start)
    ipcMain.removeHandler(GT.stop)
    ipcMain.removeHandler(GT.applyNow)
    ipcMain.removeHandler(GT.clearLog)
  }
}
