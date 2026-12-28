import { BrowserWindow, ipcMain } from 'electron'
import { AR, type ArAccountRef, type ArConfig, type ArLink, type ArState } from '@shared/autoreact'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import AutoReactDriver from './react.js'

const flog = moduleLog('autoreact')
const MAX_LOGS = 60

const DEFAULT_CONFIG: ArConfig = {
  enabled: false,
  mode: 'mirror',
  emojis: ['👍'],
  guildId: '',
  channelIds: [],
  targetUserId: '',
  delaySeconds: 0,
  ignoreBots: true
}

interface StatusEvent {
  link: ArLink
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
  setConfig(config: ArConfig): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: () => void): void
}

function sanitizeConfig(c: ArConfig): ArConfig {
  const next = { ...c }
  next.enabled = c.enabled === true
  if (Array.isArray(next.emojis)) next.emojis = next.emojis.slice(0, 5)
  return next
}

export function setupAutoReact(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // Auto React settings. The driver reads `config.enabled`, so that flag stays
  // the source of truth; the store's per-account enabled flag mirrors it.
  const store = createPerAccountStore<ArConfig>({
    module: 'autoreact',
    defaults: { ...DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  // config.enabled may only switch an account off: it is kept from old files, so
  // turning an account on stays a user action.
  for (const id of store.accountIds()) {
    if (!store.getConfig(id).enabled) store.setEnabled(id, false)
  }

  // Reaction counters + logs, kept per account in memory (reset on restart).
  const reactions = new Map<string, number>()
  const logsByAcct = new Map<string, ArState['logs']>()
  const logsFor = (id: string | null): ArState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): ArAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ArState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as ArLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: { ...store.getConfig(id), enabled: store.getEnabled(id) },
      reactions: id ? (reactions.get(id) ?? 0) : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(AR.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (AutoReactDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('reaction', () => {
      reactions.set(id, (reactions.get(id) ?? 0) + 1)
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<ArConfig>({
    id: 'autoreact',
    nameKey: 'mod.autoreact.name',
    store,
    createDriver,
    // config.enabled is the driver's source of truth: keep it true while running.
    onAttach: (id, driver) => (driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: true }),
    // stored at the click: a login that fails must not undo it at the next launch
    onChoice: (id, on) => {
      if (on) store.patchConfig(id, { enabled: true })
    },
    onActiveChange: (id, driver, on) => {
      // stopping (quit included) is not stored: the account flag alone decides the resume
      if (on) store.patchConfig(id, { enabled: true })
      ;(driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: on })
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: reactions.get(id) ?? 0, labelKey: 'sbact.reactions' })
  })

  void multi.resumeSaved()

  ipcMain.handle(AR.getState, (): ArState => state())
  ipcMain.handle(AR.setAccount, (_e, id: string | null): ArState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(AR.setConfig, async (_e, patch: Partial<ArConfig>): Promise<ArState> => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    // Toggling `enabled` in the config starts/stops this account's reactor; any
    // other change just updates the live driver.
    if (patch && 'enabled' in patch) {
      await multi.setEnabledFor(id, !!next.enabled)
    } else {
      const d = multi.driverFor(id) as DriverLike | null
      if (d) d.setConfig(next)
    }
    return state()
  })
  ipcMain.handle(AR.connect, async (): Promise<ArState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AR.disconnect, (): ArState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(AR.clearLog, (): ArState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Auto React prêt (multi-comptes)')

  // ---- Remote settings (phone): scalar options and plain string lists.
  sbSettings.register('autoreact', {
    fields: () => [
      { kind: 'select', key: 'mode', label: 'Mode', labelEn: 'Mode', options: [{ value: 'mirror', label: 'Copier les réactions', labelEn: 'Mirror reactions' }, { value: 'target', label: 'Réagir à un membre', labelEn: 'React to one member' }] },
      { kind: 'text', key: 'guildId', label: 'ID du serveur', labelEn: 'Server ID', max: 25 },
      { kind: 'text', key: 'targetUserId', label: 'ID du membre ciblé (mode membre)', labelEn: 'Target member ID (member mode)', max: 25 },
      { kind: 'number', key: 'delaySeconds', label: 'Délai avant de réagir (s)', labelEn: 'Delay before reacting (s)', min: 0, max: 3600, step: 1 },
      { kind: 'toggle', key: 'ignoreBots', label: 'Ignorer les bots', labelEn: 'Ignore bots' },
      { kind: 'list', key: 'emojis', label: 'Emojis de réaction', labelEn: 'Reaction emojis', hint: '5 maximum. Liste vide = 👍.', hintEn: '5 at most. Empty list = 👍.', itemMax: 64, maxItems: 5, placeholder: '👍 ou <:nom:id>' },
      { kind: 'list', key: 'channelIds', label: 'Salons autorisés (ID)', labelEn: 'Allowed channels (ID)', hint: 'Vide = tous.', hintEn: 'Empty = all.', itemMax: 25, maxItems: 200, placeholder: 'ID du salon' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { mode: c.mode, guildId: c.guildId, targetUserId: c.targetUserId, delaySeconds: c.delaySeconds, ignoreBots: c.ignoreBots, emojis: c.emojis, channelIds: c.channelIds }
    },
    setValue: (accountId, key, value) => {
      let v = value
      if (key === 'channelIds' && Array.isArray(value)) {
        v = [...new Set(value.map((x) => x.replace(/\D/g, '')).filter(Boolean))]
      } else if (key === 'emojis' && Array.isArray(value) && !value.length) {
        v = ['👍'] // same fallback as the PC page
      }
      const next = store.patchConfig(accountId, { [key]: v } as Partial<ArConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(next)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('autoreact')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AR.getState)
    ipcMain.removeHandler(AR.setAccount)
    ipcMain.removeHandler(AR.setConfig)
    ipcMain.removeHandler(AR.connect)
    ipcMain.removeHandler(AR.disconnect)
    ipcMain.removeHandler(AR.clearLog)
  }
}
