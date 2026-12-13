import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  ARP,
  ARP_DEFAULT_CONFIG,
  type ArpAccountRef,
  type ArpConfig,
  type ArpGlobals,
  type ArpLink,
  type ArpLog,
  type ArpRule,
  type ArpState,
  type ArpStats
} from '@shared/autoresponder'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import AutoResponderDriver from './autoresponder.js'

const flog = moduleLog('autoresponder')
const MAX_LOGS = 80

interface StatusEvent {
  link: ArpLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface FiredEvent {
  rule: string
  author: string
  guild: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: ArpConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'fired', cb: (f: FiredEvent) => void): void
  on(event: 'tick', cb: () => void): void
}

const GLOBAL_KEYS: (keyof ArpGlobals)[] = [
  'globalCooldown',
  'defaultUserCooldown',
  'typingSimulation',
  'ignoreBots',
  'ignoreDms',
  'mentionOnlyDefault',
  'targetGuildId'
]

export function setupAutoResponder(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autoresponder')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let config: ArpConfig = { ...ARP_DEFAULT_CONFIG, rules: [] }
  let stats: ArpStats = { totalResponses: 0, lastRule: 'None', lastAt: 0 }
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (raw.config && typeof raw.config === 'object') {
        config = { ...ARP_DEFAULT_CONFIG, ...raw.config }
        config.rules = Array.isArray(raw.config.rules) ? raw.config.rules : []
      }
      if (raw.stats && typeof raw.stats === 'object') stats = { ...stats, ...raw.stats }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, config, stats }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (AutoResponderDriver as unknown as { new (): DriverLike })()
  driver.setConfig(config)

  let link: ArpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: ArpLog[] = []

  const accounts = (): ArpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ArpState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    config,
    stats,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(ARP.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    push()
  })
  driver.on('fired', (f) => {
    stats.totalResponses += 1
    stats.lastRule = f.rule
    stats.lastAt = f.at
    logs = [{ rule: f.rule, author: f.author, guild: f.guild, at: f.at }, ...logs].slice(0, MAX_LOGS)
    save()
    push()
  })
  driver.on('tick', () => {
    // Rule counters live on the shared config object; just persist + refresh.
    save()
    push()
  })
  driver.on('log', (l) => {
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
  })

  const consumer = makeConsumer({
    id: 'autoresponder',
    nameKey: 'mod.autoresponder.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    },
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  const syncDriver = (): void => driver.setConfig(config)

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(ARP.getState, (): ArpState => state())
  ipcMain.handle(ARP.setAccount, (_e, id: string | null): ArpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(ARP.connect, async (): Promise<ArpState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(ARP.disconnect, (): ArpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(ARP.setEnabled, (_e, on: boolean): ArpState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(ARP.setGlobals, (_e, patch: Partial<ArpGlobals>): ArpState => {
    const clean: Partial<ArpGlobals> = {}
    for (const k of GLOBAL_KEYS) {
      if (patch && k in patch) (clean as Record<string, unknown>)[k] = patch[k]
    }
    config = { ...config, ...clean }
    save()
    syncDriver()
    push()
    return state()
  })
  ipcMain.handle(ARP.saveRule, (_e, rule: ArpRule): ArpState => {
    if (!rule || !rule.id) return state()
    const idx = config.rules.findIndex((r) => r.id === rule.id)
    if (idx >= 0) {
      // Preserve runtime counters the UI does not send back.
      const prev = config.rules[idx]
      config.rules[idx] = { ...rule, triggersCount: prev.triggersCount, lastTriggered: prev.lastTriggered }
    } else {
      config.rules = [...config.rules, rule]
    }
    save()
    syncDriver()
    push()
    return state()
  })
  ipcMain.handle(ARP.deleteRule, (_e, id: string): ArpState => {
    config.rules = config.rules.filter((r) => r.id !== id)
    save()
    syncDriver()
    push()
    return state()
  })
  ipcMain.handle(ARP.toggleRule, (_e, id: string): ArpState => {
    config.rules = config.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    save()
    syncDriver()
    push()
    return state()
  })
  ipcMain.handle(ARP.clearStats, (): ArpState => {
    stats = { totalResponses: 0, lastRule: 'None', lastAt: 0 }
    config.rules = config.rules.map((r) => ({ ...r, triggersCount: 0, lastTriggered: 0 }))
    save()
    syncDriver()
    push()
    return state()
  })
  ipcMain.handle(ARP.clearLog, (): ArpState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Auto Responder prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(ARP.getState)
    ipcMain.removeHandler(ARP.setAccount)
    ipcMain.removeHandler(ARP.connect)
    ipcMain.removeHandler(ARP.disconnect)
    ipcMain.removeHandler(ARP.setEnabled)
    ipcMain.removeHandler(ARP.setGlobals)
    ipcMain.removeHandler(ARP.saveRule)
    ipcMain.removeHandler(ARP.deleteRule)
    ipcMain.removeHandler(ARP.toggleRule)
    ipcMain.removeHandler(ARP.clearStats)
    ipcMain.removeHandler(ARP.clearLog)
  }
}
