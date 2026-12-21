import { BrowserWindow, ipcMain } from 'electron'
import { RL, type RlAccountRef, type RlConfig, type RlEvent, type RlLink, type RlState } from '@shared/reactlogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import ReactionLoggerDriver from './react.js'

const flog = moduleLog('reactlogger')
const MAX_LOGS = 60
const MAX_EVENTS = 80

const DEFAULT_CONFIG: RlConfig = { webhookUrl: '', mode: 'all', channels: [], logRemove: false, skipBots: true }

function cleanId(raw: string): string {
  return String(raw || '').replace(/[<@!#&>]/g, '').trim()
}

function sanitize(c: RlConfig): RlConfig {
  const channels: string[] = []
  if (Array.isArray(c.channels)) {
    for (const raw of c.channels) {
      const id = cleanId(String(raw ?? ''))
      if (/^\d{5,25}$/.test(id) && !channels.includes(id)) channels.push(id)
    }
  }
  return {
    webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
    mode: c.mode === 'monitored' ? 'monitored' : 'all',
    channels: channels.slice(0, 100),
    logRemove: c.logRemove === true,
    skipBots: c.skipBots !== false
  }
}

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(patch: Partial<RlConfig>): void
  test(): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'reaction', cb: (e: RlEvent) => void): void
}

export function setupReactLogger(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework). Phase 3: each account logs reactions at the
  // same time, with its own config and feed.
  const store = createPerAccountStore<RlConfig>({
    module: 'reactlogger',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })

  // Live feed + logs, kept per account in memory (reset on restart).
  const feed = new Map<string, RlEvent[]>()
  const logsByAcct = new Map<string, RlState['logs']>()
  const logsFor = (id: string | null): RlState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const eventsFor = (id: string | null): RlEvent[] => (id ? feed.get(id) ?? [] : [])
  const accounts = (): RlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): RlState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as RlLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      events: eventsFor(id),
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(RL.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (ReactionLoggerDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('reaction', (e) => {
      feed.set(id, [e, ...eventsFor(id)].slice(0, MAX_EVENTS))
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<RlConfig>({
    id: 'reactlogger',
    nameKey: 'mod.reactlogger.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: eventsFor(id).length, labelKey: 'sbact.reactions' })
  })

  void multi.resumeSaved()

  const applyLive = (id: string | null): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(store.getConfig(id))
  }

  ipcMain.handle(RL.getState, (): RlState => state())
  ipcMain.handle(RL.setAccount, (_e, id: string | null): RlState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(RL.setConfig, (_e, patch: Partial<RlConfig>): RlState => {
    store.patchConfig(currentId(), patch || {})
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(RL.connect, async (): Promise<RlState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(RL.disconnect, (): RlState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(RL.addChannel, (_e, channelId: string): RlState => {
    const id = cleanId(channelId)
    const cfg = store.getConfig(currentId())
    if (/^\d{5,25}$/.test(id) && !cfg.channels.includes(id)) {
      store.patchConfig(currentId(), { channels: [...cfg.channels, id] })
      applyLive(currentId())
    }
    return state()
  })
  ipcMain.handle(RL.removeChannel, (_e, channelId: string): RlState => {
    const id = String(channelId || '').trim()
    const cfg = store.getConfig(currentId())
    store.patchConfig(currentId(), { channels: cfg.channels.filter((c) => c !== id) })
    applyLive(currentId())
    return state()
  })
  ipcMain.handle(RL.test, async () => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live.test()
    const d = new (ReactionLoggerDriver as unknown as { new (): DriverLike })()
    d.setConfig(store.getConfig(currentId()))
    return d.test()
  })
  ipcMain.handle(RL.clearFeed, (): RlState => {
    const id = currentId()
    if (id) feed.set(id, [])
    send()
    return state()
  })
  ipcMain.handle(RL.clearLog, (): RlState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Reaction Logger prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('reactlogger', {
    fields: [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 300, placeholder: 'https://discord.com/api/webhooks/...' },
      { kind: 'select', key: 'mode', label: 'Salons suivis', labelEn: 'Channels', options: [{ value: 'all', label: 'Tous', labelEn: 'All' }, { value: 'monitored', label: 'Seulement la liste', labelEn: 'Only the list' }] },
      { kind: 'toggle', key: 'logRemove', label: 'Noter aussi les réactions retirées', labelEn: 'Also log removed reactions' },
      { kind: 'toggle', key: 'skipBots', label: 'Ignorer les bots', labelEn: 'Skip bots' },
      { kind: 'list', key: 'channels', label: 'Salons surveillés (IDs)', labelEn: 'Watched channels (IDs)', itemMax: 30, maxItems: 100, placeholder: 'ID du salon' }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<RlConfig>)
      applyLive(accountId)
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
    ipcMain.removeHandler(RL.getState)
    ipcMain.removeHandler(RL.setAccount)
    ipcMain.removeHandler(RL.setConfig)
    ipcMain.removeHandler(RL.connect)
    ipcMain.removeHandler(RL.disconnect)
    ipcMain.removeHandler(RL.addChannel)
    ipcMain.removeHandler(RL.removeChannel)
    ipcMain.removeHandler(RL.test)
    ipcMain.removeHandler(RL.clearFeed)
    ipcMain.removeHandler(RL.clearLog)
  }
}
