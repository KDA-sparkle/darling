import { BrowserWindow, ipcMain } from 'electron'
import { GC, GC_DEFAULT_CONFIG, type GcAccountRef, type GcConfig, type GcGuild, type GcLink, type GcLog, type GcState } from '@shared/guildclone'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import GuildCloneDriver from './guildclone.js'

const flog = moduleLog('guildclone')
const MAX_LOGS = 200

interface StatusEvent {
  link: GcLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: GcConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  run(): Promise<void>
  stop(): void
  listGuilds(): GcGuild[]
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: GcLog) => void): void
  on(event: 'running', cb: (r: boolean) => void): void
}

function sanitizeConfig(c: GcConfig): GcConfig {
  return {
    ...c,
    sourceId: String(c.sourceId ?? '').replace(/\D/g, ''),
    targetId: String(c.targetId ?? '').replace(/\D/g, '')
  }
}

export function setupGuildClone(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own settings.
  const store = createPerAccountStore<GcConfig>({
    module: 'guildclone',
    defaults: { ...GC_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Running flag, guild list and logs kept per account, so several accounts can
  // stay connected and clone at once (hub rework, Phase 3).
  const runningByAcct = new Map<string, boolean>()
  const guildsByAcct = new Map<string, GcGuild[]>()
  const logsByAcct = new Map<string, GcLog[]>()
  const logsFor = (id: string | null): GcLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): GcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): GcState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as GcLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      running: id ? runningByAcct.get(id) === true : false,
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(GC.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const refreshGuildsFor = (id: string): void => {
    const d = multi.driverFor(id) as DriverLike | null
    try {
      guildsByAcct.set(id, d && d.isOnline() ? d.listGuilds() : [])
    } catch {
      guildsByAcct.set(id, [])
    }
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (GuildCloneDriver as unknown as { new (): DriverLike })()
    driver.on('running', (r) => {
      runningByAcct.set(id, r)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<GcConfig>({
    id: 'guildclone',
    nameKey: 'mod.guildclone.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => {
      runningByAcct.delete(id)
      guildsByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      refreshGuildsFor(id)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(GC.getState, (): GcState => state())
  ipcMain.handle(GC.setAccount, (_e, id: string | null): GcState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(GC.connect, async (): Promise<GcState> => {
    await multi.setEnabledFor(currentId(), true)
    const id = currentId()
    if (id) refreshGuildsFor(id)
    push()
    return state()
  })
  ipcMain.handle(GC.disconnect, (): GcState => {
    const id = currentId()
    void multi.setEnabledFor(id, false)
    if (id) guildsByAcct.set(id, [])
    return state()
  })
  ipcMain.handle(GC.setConfig, (_e, patch: Partial<GcConfig>): GcState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
    push()
    return state()
  })
  ipcMain.handle(GC.run, async (): Promise<GcState> => {
    void (multi.driverFor(currentId()) as DriverLike | null)?.run()
    return state()
  })
  ipcMain.handle(GC.stop, (): GcState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(GC.clearLog, (): GcState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Server Clone prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('guildclone', {
    fields: () => [
      { kind: 'text', key: 'sourceId', label: 'Serveur source (ID)', labelEn: 'Source server (ID)', max: 25 },
      { kind: 'text', key: 'targetId', label: 'Serveur cible (ID)', labelEn: 'Target server (ID)', max: 25 },
      { kind: 'toggle', key: 'cloneServerInfo', label: 'Copier le nom et l’icône', labelEn: 'Copy the name and icon' },
      { kind: 'toggle', key: 'clonePerms', label: 'Copier les permissions des salons', labelEn: 'Copy channel permissions' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { sourceId: c.sourceId, targetId: c.targetId, cloneServerInfo: c.cloneServerInfo, clonePerms: c.clonePerms }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<GcConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('guildclone')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GC.getState)
    ipcMain.removeHandler(GC.setAccount)
    ipcMain.removeHandler(GC.connect)
    ipcMain.removeHandler(GC.disconnect)
    ipcMain.removeHandler(GC.setConfig)
    ipcMain.removeHandler(GC.run)
    ipcMain.removeHandler(GC.stop)
    ipcMain.removeHandler(GC.clearLog)
  }
}
