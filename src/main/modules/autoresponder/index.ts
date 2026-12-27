import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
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
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { documentFile, parseObject } from '../../vaultFile'
import { createPerAccountStore, flatFile } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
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
  guildId?: string | null
  channelId?: string | null
  messageId?: string | null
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
  // Never rewritten while it cannot be read: the counters on disk are kept.
  const statsDisk = documentFile<Record<string, unknown>>(statsFile, {
    name: 'autoresponder',
    parse: (text) => parseObject(text),
    empty: () => ({})
  })
  for (const [id, st] of Object.entries(statsDisk.load())) {
    if (st && typeof st === 'object') stats[id] = { ...EMPTY_STATS(), ...(st as Partial<ArpStats>) }
  }
  const saveStats = (): boolean => statsDisk.save(stats)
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
    sanitize: sanitizeConfig,
    keepLegacy: true,
    migrate: (raw) => flatFile(raw, ['config', 'stats'], (r) => r.config),
    adopt: (old, id) => {
      if (!old.stats || typeof old.stats !== 'object') return true
      stats[id] = { ...EMPTY_STATS(), ...(old.stats as Partial<ArpStats>) }
      return saveStats()
    }
  })
  // The old flat file kept one `stats` block for its one account.
  const old = store.legacy()
  if (typeof old?.accountId === 'string' && old.stats && typeof old.stats === 'object') {
    stats[old.accountId] ??= { ...EMPTY_STATS(), ...(old.stats as Partial<ArpStats>) }
  }
  if (saveStats()) store.dropLegacy()

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): ArpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  // Per account, in memory: the live config object the driver bumps counters on,
  // plus the response log. `liveFor` loads from the store on first use so rule
  // editing works even when the account is not currently running.
  const liveByAcct = new Map<string, ArpConfig>()
  const liveFor = (id: string | null): ArpConfig => {
    if (!id) return { ...ARP_DEFAULT_CONFIG, rules: [] }
    let v = liveByAcct.get(id)
    if (!v) {
      v = store.getConfig(id)
      liveByAcct.set(id, v)
    }
    return v
  }
  const logsByAcct = new Map<string, ArpLog[]>()
  const logsFor = (id: string | null): ArpLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  // Persist an account's live config and hand the stored copy back to its driver,
  // so in-place counter bumps keep landing in the store.
  const commitFor = (id: string | null): void => {
    if (!id) return
    const v = store.setConfig(id, liveFor(id))
    liveByAcct.set(id, v)
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(v)
  }

  const state = (): ArpState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as ArpLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: liveFor(id),
      stats: statsFor(id),
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(ARP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (AutoResponderDriver as unknown as { new (): DriverLike })()
    driver.on('fired', (f) => {
      const st = statsFor(id)
      st.totalResponses += 1
      st.lastRule = f.rule
      st.lastAt = f.at
      logsByAcct.set(
        id,
        [
          { rule: f.rule, author: f.author, guild: f.guild, at: f.at, guildId: f.guildId, channelId: f.channelId, messageId: f.messageId },
          ...logsFor(id)
        ].slice(0, MAX_LOGS)
      )
      saveStats()
      commitFor(id)
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('tick', () => {
      commitFor(id)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
    })
    return driver
  }

  const multi = makeMultiConsumer<ArpConfig>({
    id: 'autoresponder',
    nameKey: 'mod.autoresponder.name',
    store,
    createDriver,
    onAttach: (id, driver) => {
      const v = store.getConfig(id)
      liveByAcct.set(id, v)
      ;(driver as DriverLike).setConfig(v)
    },
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: statsFor(id).totalResponses, labelKey: 'sbact.sent' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(ARP.getState, (): ArpState => state())
  ipcMain.handle(ARP.setAccount, (_e, id: string | null): ArpState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(ARP.connect, async (): Promise<ArpState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(ARP.disconnect, (): ArpState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(ARP.setEnabled, async (_e, on: boolean): Promise<ArpState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(ARP.setGlobals, (_e, patch: Partial<ArpGlobals>): ArpState => {
    const id = currentId()
    const clean: Partial<ArpGlobals> = {}
    for (const k of GLOBAL_KEYS) {
      if (patch && k in patch) (clean as Record<string, unknown>)[k] = patch[k]
    }
    liveByAcct.set(id ?? '', { ...liveFor(id), ...clean })
    commitFor(id)
    send()
    return state()
  })
  ipcMain.handle(ARP.saveRule, (_e, rule: ArpRule): ArpState => {
    if (!rule || !rule.id) return state()
    const id = currentId()
    const live = liveFor(id)
    const idx = live.rules.findIndex((r) => r.id === rule.id)
    if (idx >= 0) {
      // Preserve runtime counters the UI does not send back.
      const prev = live.rules[idx]
      live.rules[idx] = { ...rule, triggersCount: prev.triggersCount, lastTriggered: prev.lastTriggered }
    } else {
      live.rules = [...live.rules, rule]
    }
    commitFor(id)
    send()
    return state()
  })
  ipcMain.handle(ARP.deleteRule, (_e, ruleId: string): ArpState => {
    const id = currentId()
    const live = liveFor(id)
    live.rules = live.rules.filter((r) => r.id !== ruleId)
    commitFor(id)
    send()
    return state()
  })
  ipcMain.handle(ARP.toggleRule, (_e, ruleId: string): ArpState => {
    const id = currentId()
    const live = liveFor(id)
    live.rules = live.rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    commitFor(id)
    send()
    return state()
  })
  ipcMain.handle(ARP.clearStats, (): ArpState => {
    const id = currentId()
    if (id) stats[id] = EMPTY_STATS()
    saveStats()
    const live = liveFor(id)
    live.rules = live.rules.map((r) => ({ ...r, triggersCount: 0, lastTriggered: 0 }))
    commitFor(id)
    send()
    return state()
  })
  ipcMain.handle(ARP.clearLog, (): ArpState => {
    logsByAcct.set(currentId() ?? '', [])
    send()
    return state()
  })

  flog.info('module Auto Responder prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('autoresponder', {
    fields: () => [
      { kind: 'number', key: 'globalCooldown', label: 'Délai global entre réponses (s)', labelEn: 'Global cooldown between replies (s)', min: 0.5, max: 3600, step: 0.5 },
      { kind: 'number', key: 'defaultUserCooldown', label: 'Délai par membre des nouvelles règles (s)', labelEn: 'Per-member cooldown for new rules (s)', min: 0, max: 86400, step: 1 },
      { kind: 'toggle', key: 'typingSimulation', label: 'Simuler la frappe', labelEn: 'Simulate typing' },
      { kind: 'toggle', key: 'ignoreBots', label: 'Ignorer les bots', labelEn: 'Ignore bots' },
      { kind: 'toggle', key: 'ignoreDms', label: 'Ignorer les MP', labelEn: 'Ignore DMs' },
      { kind: 'toggle', key: 'mentionOnlyDefault', label: 'Exiger une mention pour toutes les règles', labelEn: 'Require a mention for every rule' },
      { kind: 'text', key: 'targetGuildId', label: 'Seulement ce serveur (ID, vide = tous)', labelEn: 'Only this server (ID, empty = all)', max: 25 }
    ],
    getValues: (accountId) => {
      const c = liveFor(accountId)
      return { globalCooldown: c.globalCooldown, defaultUserCooldown: c.defaultUserCooldown, typingSimulation: c.typingSimulation, ignoreBots: c.ignoreBots, ignoreDms: c.ignoreDms, mentionOnlyDefault: c.mentionOnlyDefault, targetGuildId: c.targetGuildId }
    },
    setValue: (accountId, key, value) => {
      liveByAcct.set(accountId, { ...liveFor(accountId), [key]: value })
      commitFor(accountId)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('autoresponder')
    try {
      multi.dispose()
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
