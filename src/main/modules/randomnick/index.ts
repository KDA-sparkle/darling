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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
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

  // Live guild list kept per account, so each enabled account rotates on its own
  // login at once (hub rework, Phase 3). Rotation is coupled to the connection.
  const guildsByAcct = new Map<string, RnGuildRef[]>()

  const accounts = (): RnAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): RnState => {
    const id = currentId()
    const st = multi.statusFor(id)
    const a = actFor(id)
    return {
      link: st.link as RnLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      enabled: id ? multi.isActiveFor(id) : false,
      config: store.getConfig(id),
      lastNick: a.lastNick,
      rolledCount: a.count,
      logs: a.logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(RN.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (RandomNickDriver as unknown as { new (): DriverLike })()
    driver.on('guilds', (g) => {
      guildsByAcct.set(id, g)
      sendIfSelected(id)
    })
    driver.on('rolled', (r) => {
      const a = actFor(id)
      a.lastNick = r.nick
      if (r.ok) a.count += 1
      a.logs = [{ nick: r.nick, guild: r.guild, ok: r.ok, at: r.at }, ...a.logs].slice(0, MAX_LOGS)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
    })
    return driver
  }

  const multi = makeMultiConsumer<RnConfig>({
    id: 'randomnick',
    nameKey: 'mod.randomnick.name',
    store,
    createDriver,
    // Connecting starts auto-rotation: load config and arm it.
    onAttach: (id, driver) => {
      ;(driver as DriverLike).setConfig(store.getConfig(id))
      ;(driver as DriverLike).setEnabled(true)
    },
    onDispose: (id) => guildsByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') guildsByAcct.set(id, [])
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(RN.getState, (): RnState => state())
  ipcMain.handle(RN.setAccount, (_e, id: string | null): RnState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(RN.connect, async (): Promise<RnState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(RN.disconnect, (): RnState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(RN.setEnabled, async (_e, on: boolean): Promise<RnState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(RN.setConfig, (_e, patch: Partial<RnConfig>): RnState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
    push()
    return state()
  })
  ipcMain.handle(RN.rollNow, async (): Promise<RnState> => {
    await (multi.driverFor(currentId()) as DriverLike | null)?.roll()
    return state()
  })
  ipcMain.handle(RN.clearLog, (): RnState => {
    const a = actFor(currentId())
    a.logs = []
    a.count = 0
    return state()
  })

  flog.info('module Random Nickname prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('randomnick', {
    fields: [
      { kind: 'select', key: 'theme', label: 'Thème', labelEn: 'Theme', options: [{ value: 'random', label: 'Aléatoire', labelEn: 'Random' }, { value: 'tech', label: 'Tech', labelEn: 'Tech' }, { value: 'food', label: 'Bouffe', labelEn: 'Food' }, { value: 'animal', label: 'Animaux', labelEn: 'Animals' }, { value: 'job', label: 'Métiers', labelEn: 'Jobs' }, { value: 'military', label: 'Militaire', labelEn: 'Military' }, { value: 'location', label: 'Enseignes', labelEn: 'Places' }, { value: 'status', label: 'Statut', labelEn: 'Status' }, { value: 'gaming', label: 'Gaming', labelEn: 'Gaming' }] },
      { kind: 'text', key: 'target', label: 'Serveur (all = tous, sinon ID)', labelEn: 'Server (all = every server, else an ID)', max: 25, placeholder: 'all' },
      { kind: 'number', key: 'rotateMinutes', label: 'Changer toutes les (min, 0 = à la main)', labelEn: 'Rotate every (min, 0 = manual)', min: 0, max: 1440, step: 1 }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<RnConfig>)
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
