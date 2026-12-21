import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ML, type MlAccountRef, type MlConfig, type MlLink, type MlServer, type MlState } from '@shared/msglogger'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import { cleanIdList } from '../../selfbot/idList'
import MsgLoggerDriver from './srvlog.js'

const flog = moduleLog('msglogger')
const MAX_LOGS = 60

const DEFAULT_CONFIG: MlConfig = {
  webhookUrl: '',
  logDeleted: true,
  logEdited: true,
  logBulk: true,
  includeDms: false,
  skipBots: true,
  verbose: false
}

// Per account, this module keeps both the MlConfig and its own watched-servers
// list. The shared type only covers MlConfig, so we wrap both in a local type
// and store that per account (hub rework, Option B).
interface Stored {
  config: MlConfig
  servers: MlServer[]
}

const DEFAULTS: Stored = { config: { ...DEFAULT_CONFIG }, servers: [] }

function cleanServers(arr: unknown): MlServer[] {
  if (!Array.isArray(arr)) return []
  const out: MlServer[] = []
  for (const raw of arr) {
    const s = (raw || {}) as Record<string, unknown>
    const id = String(s.id ?? '').trim()
    if (/^\d{5,25}$/.test(id) && !out.some((x) => x.id === id)) {
      out.push({ id, name: typeof s.name === 'string' && s.name ? s.name : id })
    }
  }
  return out.slice(0, 100)
}

function sanitize(s: Stored): Stored {
  const c = (s.config || {}) as MlConfig
  return {
    config: {
      webhookUrl: typeof c.webhookUrl === 'string' ? c.webhookUrl.trim() : '',
      logDeleted: c.logDeleted !== false,
      logEdited: c.logEdited !== false,
      logBulk: c.logBulk !== false,
      includeDms: c.includeDms === true,
      skipBots: c.skipBots !== false,
      verbose: c.verbose === true
    },
    servers: cleanServers(s.servers)
  }
}

// Convert the old flat file `{ accountId, config, servers }` into the per-account
// store shape before the store loads it (the generic migration only knows the
// `{ accountId, enabled, config }` layout, which would drop `servers`).
function premigrate(): void {
  const dir = join(app.getPath('userData'), 'msglogger')
  const file = join(dir, 'config.json')
  try {
    if (!existsSync(file)) return
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object') return
    if (raw.accounts && typeof raw.accounts === 'object') return // already new shape
    const id = typeof raw.accountId === 'string' ? raw.accountId : null
    const stored: Stored = sanitize({
      config: { ...DEFAULT_CONFIG, ...(raw.config && typeof raw.config === 'object' ? raw.config : {}) },
      servers: Array.isArray(raw.servers) ? raw.servers : []
    })
    const next = {
      accountId: id,
      accounts: id ? { [id]: { enabled: false, config: stored } } : {}
    }
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
    flog.info('config migrée vers le format par compte')
  } catch (err) {
    flog.warn(`pré-migration config : ${(err as Error).message}`)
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
  setConfig(patch: Partial<MlConfig>): void
  setServers(ids: string[]): void
  resolveGuild(id: string): { id: string; name: string } | null
  postWebhook(p: unknown): Promise<{ ok: boolean; error?: string }>
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'count', cb: () => void): void
}

export function setupMsgLogger(getWindow: () => BrowserWindow | null): () => void {
  premigrate()
  const store = createPerAccountStore<Stored>({
    module: 'msglogger',
    defaults: { ...DEFAULTS },
    sanitize
  })

  // Live counters + logs, kept per account in memory (reset on restart).
  const logged = new Map<string, number>()
  const logsByAcct = new Map<string, MlState['logs']>()
  const logsFor = (id: string | null): MlState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): MlAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyTo = (id: string, driver: DriverLike): void => {
    const s = store.getConfig(id)
    driver.setConfig(s.config)
    driver.setServers(s.servers.map((x) => x.id))
  }

  const state = (): MlState => {
    const id = currentId()
    const s = store.getConfig(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as MlLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: s.config,
      servers: s.servers,
      logged: id ? logged.get(id) ?? 0 : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(ML.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  // One driver per account (Phase 3), listeners keyed by account id.
  const createDriver = (id: string): DriverLike => {
    const driver = new (MsgLoggerDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      if (l.level === 'error') flog.warn(l.text)
      logsByAcct.set(id, [{ ...l }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('count', () => {
      logged.set(id, (logged.get(id) ?? 0) + 1)
      sendIfSelected(id)
      multi.refresh()
    })
    return driver
  }

  const multi = makeMultiConsumer<Stored>({
    id: 'msglogger',
    nameKey: 'mod.msglogger.name',
    store,
    createDriver,
    onAttach: (id, driver) => applyTo(id, driver as DriverLike),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: logged.get(id) ?? 0, labelKey: 'sbact.logged' })
  })

  void multi.resumeSaved()

  // A throwaway driver (no shared client) to post the webhook test / resolve a
  // guild name when the selected account is not currently running.
  const utilDriver = (): DriverLike => {
    const live = multi.driverFor(currentId()) as DriverLike | null
    if (live) return live
    const d = new (MsgLoggerDriver as unknown as { new (): DriverLike })()
    applyTo(currentId() ?? '', d)
    return d
  }

  ipcMain.handle(ML.getState, (): MlState => state())
  ipcMain.handle(ML.setAccount, (_e, id: string | null): MlState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(ML.setConfig, (_e, patch: Partial<MlConfig>): MlState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, config: { ...s.config, ...(patch || {}) } })
    const d = multi.driverFor(id) as DriverLike | null
    if (d) applyTo(id as string, d)
    send()
    return state()
  })
  ipcMain.handle(ML.connect, async (): Promise<MlState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(ML.disconnect, (): MlState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(ML.addServer, (_e, serverId: string): MlState => {
    const gid = String(serverId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    if (/^\d{5,25}$/.test(gid) && !s.servers.some((x) => x.id === gid)) {
      const live = multi.driverFor(id) as DriverLike | null
      const resolved = live ? live.resolveGuild(gid) : null
      store.setConfig(id, { ...s, servers: [...s.servers, { id: gid, name: resolved ? resolved.name : gid }] })
      if (live) applyTo(id as string, live)
    }
    return state()
  })
  ipcMain.handle(ML.removeServer, (_e, serverId: string): MlState => {
    const gid = String(serverId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, servers: s.servers.filter((x) => x.id !== gid) })
    const live = multi.driverFor(id) as DriverLike | null
    if (live) applyTo(id as string, live)
    return state()
  })
  ipcMain.handle(ML.test, async () => {
    return utilDriver().postWebhook({
      username: 'Server Message Logger',
      embeds: [{ title: 'Test Server Message Logger', description: 'Ceci est un test.', color: 0x8b5cf6 }]
    })
  })
  ipcMain.handle(ML.clearLog, (): MlState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Server Message Logger prêt (multi-comptes)')

  // Phone Link: the settings the phone can edit for one account.
  const stopRemoteSettings = registerRemoteSettings('msglogger', {
    fields: [
      { kind: 'text', key: 'webhookUrl', label: 'URL du webhook', labelEn: 'Webhook URL', max: 300, placeholder: 'https://discord.com/api/webhooks/...' },
      { kind: 'toggle', key: 'logDeleted', label: 'Messages supprimés', labelEn: 'Deleted messages' },
      { kind: 'toggle', key: 'logEdited', label: 'Messages modifiés', labelEn: 'Edited messages' },
      { kind: 'toggle', key: 'logBulk', label: 'Suppressions en masse', labelEn: 'Bulk deletions' },
      { kind: 'toggle', key: 'includeDms', label: 'Inclure les MP', labelEn: 'Include DMs' },
      { kind: 'toggle', key: 'skipBots', label: 'Ignorer les bots', labelEn: 'Skip bots' },
      { kind: 'toggle', key: 'verbose', label: 'Journal de diagnostic', labelEn: 'Diagnostic log', hint: 'Explique pourquoi chaque message est gardé ou ignoré', hintEn: 'Explains why each message is kept or skipped' },
      { kind: 'list', key: 'servers', label: 'Serveurs surveillés (IDs)', labelEn: 'Watched servers (IDs)', itemMax: 30, maxItems: 100, placeholder: 'ID du serveur' }
    ],
    read: (accountId) => {
      const s = store.getConfig(accountId)
      return { ...s.config, servers: s.servers.map((x) => x.id) }
    },
    apply: (accountId, key, value) => {
      const s = store.getConfig(accountId)
      const d = multi.driverFor(accountId) as DriverLike | null
      if (key === 'servers') {
        // Stored with their names: keep the known ones, resolve the new ones.
        const servers = cleanIdList(value).map(
          (id) => s.servers.find((x) => x.id === id) ?? { id, name: d?.resolveGuild(id)?.name ?? id }
        )
        store.setConfig(accountId, { ...s, servers })
      } else {
        store.setConfig(accountId, { ...s, config: { ...s.config, [key]: value } as MlConfig })
      }
      if (d) applyTo(accountId, d)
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
    ipcMain.removeHandler(ML.getState)
    ipcMain.removeHandler(ML.setAccount)
    ipcMain.removeHandler(ML.setConfig)
    ipcMain.removeHandler(ML.connect)
    ipcMain.removeHandler(ML.disconnect)
    ipcMain.removeHandler(ML.addServer)
    ipcMain.removeHandler(ML.removeServer)
    ipcMain.removeHandler(ML.test)
    ipcMain.removeHandler(ML.clearLog)
  }
}
