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
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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

const EMPTY_STATS = (): ArpStats => ({ totalResponses: 0, lastRule: 'None', lastAt: 0 })

function sanitizeConfig(c: ArpConfig): ArpConfig {
  return { ...c, rules: Array.isArray(c.rules) ? c.rules : [] }
}

export function setupAutoResponder(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autoresponder')
  const file = join(dir, 'config.json')
  const statsFile = join(dir, 'stats.json')

  // Per-account response stats, persisted in their own file (the per-account
  // store only keeps enabled + config). Seeded from the legacy flat config
  // file, which kept a single `stats` block for its one account.
  const stats: Record<string, ArpStats> = {}
  try {
    if (existsSync(statsFile)) {
      const raw = JSON.parse(readFileSync(statsFile, 'utf8'))
      if (raw && typeof raw === 'object') {
        for (const [id, st] of Object.entries(raw as Record<string, unknown>)) {
          if (st && typeof st === 'object') stats[id] = { ...EMPTY_STATS(), ...(st as Partial<ArpStats>) }
        }
      }
    } else if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && !raw.accounts && typeof raw.accountId === 'string' && raw.stats && typeof raw.stats === 'object') {
        stats[raw.accountId] = { ...EMPTY_STATS(), ...raw.stats }
      }
    }
  } catch (err) {
    flog.warn(`stats illisibles : ${(err as Error).message}`)
  }
  const saveStats = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(statsFile, JSON.stringify(stats, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde des stats échouée : ${(err as Error).message}`)
    }
  }
  const statsFor = (id: string | null): ArpStats => {
    if (!id) return EMPTY_STATS()
    if (!stats[id]) stats[id] = EMPTY_STATS()
    return stats[id]
  }

  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own rules, globals and on/off flag.
  const store = createPerAccountStore<ArpConfig>({
    module: 'autoresponder',
    defaults: { ...ARP_DEFAULT_CONFIG, rules: [] },
    sanitize: sanitizeConfig
  })
  saveStats()

  const driver = new (AutoResponderDriver as unknown as { new (): DriverLike })()

  let link: ArpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: ArpLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()

  // The driver bumps rule counters in place on the config object it holds, so
  // keep that live object for the current account and persist it on change.
  let live: ArpConfig = store.getConfig(currentId())

  // Load the current account's config + enabled into the driver.
  const applyToDriver = (): void => {
    const id = currentId()
    live = store.getConfig(id)
    driver.setConfig(live)
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  // Persist `live` for the current account and hand the stored copy back to
  // the driver, so in-place counter bumps keep landing in the store.
  const commit = (): void => {
    const id = currentId()
    if (id) live = store.setConfig(id, live)
    driver.setConfig(live)
  }

  const accounts = (): ArpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ArpState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: live,
      stats: statsFor(id),
      logs
    }
  }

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
    const st = statsFor(currentId())
    st.totalResponses += 1
    st.lastRule = f.rule
    st.lastAt = f.at
    logs = [{ rule: f.rule, author: f.author, guild: f.guild, at: f.at }, ...logs].slice(0, MAX_LOGS)
    saveStats()
    commit()
    push()
  })
  driver.on('tick', () => {
    // Rule counters live on the shared config object; just persist + refresh.
    commit()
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
    getActivity: () => ({ count: statsFor(currentId()).totalResponses, labelKey: 'sbact.sent' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      // Flush the outgoing account's live counters before switching.
      commit()
      store.setCurrentAccountId(id)
      // Load the newly selected account's own settings into the driver.
      applyToDriver()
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
      store.setEnabled(currentId(), on)
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(ARP.getState, (): ArpState => state())
  ipcMain.handle(ARP.setAccount, (_e, id: string | null): ArpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(ARP.connect, async (): Promise<ArpState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(ARP.disconnect, (): ArpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(ARP.setEnabled, (_e, on: boolean): ArpState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(ARP.setGlobals, (_e, patch: Partial<ArpGlobals>): ArpState => {
    const clean: Partial<ArpGlobals> = {}
    for (const k of GLOBAL_KEYS) {
      if (patch && k in patch) (clean as Record<string, unknown>)[k] = patch[k]
    }
    live = { ...live, ...clean }
    commit()
    push()
    return state()
  })
  ipcMain.handle(ARP.saveRule, (_e, rule: ArpRule): ArpState => {
    if (!rule || !rule.id) return state()
    const idx = live.rules.findIndex((r) => r.id === rule.id)
    if (idx >= 0) {
      // Preserve runtime counters the UI does not send back.
      const prev = live.rules[idx]
      live.rules[idx] = { ...rule, triggersCount: prev.triggersCount, lastTriggered: prev.lastTriggered }
    } else {
      live.rules = [...live.rules, rule]
    }
    commit()
    push()
    return state()
  })
  ipcMain.handle(ARP.deleteRule, (_e, id: string): ArpState => {
    live.rules = live.rules.filter((r) => r.id !== id)
    commit()
    push()
    return state()
  })
  ipcMain.handle(ARP.toggleRule, (_e, id: string): ArpState => {
    live.rules = live.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    commit()
    push()
    return state()
  })
  ipcMain.handle(ARP.clearStats, (): ArpState => {
    const id = currentId()
    if (id) stats[id] = EMPTY_STATS()
    saveStats()
    live.rules = live.rules.map((r) => ({ ...r, triggersCount: 0, lastTriggered: 0 }))
    commit()
    push()
    return state()
  })
  ipcMain.handle(ARP.clearLog, (): ArpState => {
    logs = []
    push()
    return state()
  })

  flog.info('module Auto Responder prêt (config par compte)')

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
