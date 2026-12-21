import { BrowserWindow, ipcMain } from 'electron'
import { GW, GW_DEFAULT_CONFIG, GW_DELAY_CEIL, GW_DELAY_FLOOR, type GwAccountRef, type GwConfig, type GwEntry, type GwLink, type GwLog, type GwState } from '@shared/giveaway'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import GiveawayDriver from './giveaway.js'

const flog = moduleLog('giveaway')
const MAX_LOGS = 80
const MAX_ENTRIES = 50

interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: GwConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  on(event: 'log', cb: (l: GwLog) => void): void
  on(event: 'joined', cb: (e: GwEntry) => void): void
  on(event: 'skipped', cb: () => void): void
}

function cleanList(arr: unknown, numeric: boolean): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const raw of arr) {
    let s = String(raw ?? '').trim()
    if (numeric) s = s.replace(/\D/g, '')
    else s = s.toLowerCase()
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 200)
}

function sanitizeConfig(c: GwConfig): GwConfig {
  const next = { ...c }
  next.keywords = cleanList(c.keywords, false)
  next.blacklist = cleanList(c.blacklist, false)
  next.guildIds = cleanList(c.guildIds, true)
  next.channelIds = cleanList(c.channelIds, true)
  next.botsOnly = c.botsOnly !== false
  next.requireButton = c.requireButton !== false
  next.reactFallback = c.reactFallback === true
  next.minDelay = Math.max(GW_DELAY_FLOOR, Math.min(GW_DELAY_CEIL, Number(c.minDelay) || GW_DELAY_FLOOR))
  next.maxDelay = Math.max(next.minDelay, Math.min(GW_DELAY_CEIL, Number(c.maxDelay) || next.minDelay))
  return next
}

interface Activity {
  joined: number
  skipped: number
  entries: GwEntry[]
  logs: GwLog[]
}

export function setupGiveaway(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config + enabled (hub rework). Phase 3: each account runs its
  // own giveaway joiner at the same time, with its own settings and activity.
  const store = createPerAccountStore<GwConfig>({
    module: 'giveaway',
    defaults: { ...GW_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })

  // Live activity + logs, kept per account in memory (reset on restart).
  const activity = new Map<string, Activity>()
  const actFor = (id: string | null): Activity => {
    if (!id) return { joined: 0, skipped: 0, entries: [], logs: [] }
    let a = activity.get(id)
    if (!a) {
      a = { joined: 0, skipped: 0, entries: [], logs: [] }
      activity.set(id, a)
    }
    return a
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): GwAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const send = (payload: GwState): void => {
    getWindow()?.webContents.send(GW.event, payload)
  }

  const state = (): GwState => {
    const id = currentId()
    const a = actFor(id)
    const s = multi.statusFor(id)
    return {
      link: s.link as GwLink,
      tag: s.tag,
      error: s.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      config: store.getConfig(id),
      joined: a.joined,
      skipped: a.skipped,
      entries: a.entries,
      logs: a.logs
    }
  }

  // Push the page only when the event concerns the account the page is showing.
  const pushIfSelected = (id: string): void => {
    if (id === currentId()) send(state())
  }

  // Build a fresh driver bound to one account. Listeners are keyed by `id`, so
  // every running account counts its own joins independently.
  const createDriver = (id: string): DriverLike => {
    const driver = new (GiveawayDriver as unknown as { new (): DriverLike })()
    driver.on('joined', (e) => {
      const a = actFor(id)
      a.joined += 1
      a.entries = [e, ...a.entries].slice(0, MAX_ENTRIES)
      pushIfSelected(id)
      multi.refresh()
    })
    driver.on('skipped', () => {
      actFor(id).skipped += 1
      pushIfSelected(id)
    })
    driver.on('log', (l) => {
      const a = actFor(id)
      a.logs = [l, ...a.logs].slice(0, MAX_LOGS)
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      pushIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<GwConfig>({
    id: 'giveaway',
    nameKey: 'mod.giveaway.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onActiveChange: (id, driver, on) => {
      ;(driver as DriverLike).setEnabled(on)
      if (on) flog.info(`giveaway actif sur un compte`)
    },
    onStatus: (id, link, tag, error) => {
      if (link === 'online') flog.info(`compte connecté : ${tag ?? '?'}`)
      else if (link === 'error') flog.error(`erreur : ${error ?? '?'}`)
      pushIfSelected(id)
    },
    getActivity: (id) => ({ count: actFor(id).joined, labelKey: 'sbact.joined' })
  })

  // Resume accounts that were enabled before the last restart.
  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(GW.getState, (): GwState => state())
  ipcMain.handle(GW.setAccount, (_e, id: string | null): GwState => {
    // Selection only: show another account. The others keep running (Phase 3).
    store.setCurrentAccountId(id || null)
    send(state())
    return state()
  })
  ipcMain.handle(GW.connect, async (): Promise<GwState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(GW.disconnect, (): GwState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(GW.setEnabled, async (_e, on: boolean): Promise<GwState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(GW.setConfig, (_e, patch: Partial<GwConfig>): GwState => {
    const id = currentId()
    store.patchConfig(id, patch || {})
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setConfig(store.getConfig(id))
    send(state())
    return state()
  })
  ipcMain.handle(GW.reset, (): GwState => {
    const a = actFor(currentId())
    a.joined = 0
    a.skipped = 0
    a.entries = []
    send(state())
    multi.refresh()
    return state()
  })
  ipcMain.handle(GW.clearLog, (): GwState => {
    actFor(currentId()).logs = []
    send(state())
    return state()
  })

  flog.info('module Giveaway Joiner prêt (multi-comptes)')

  // ---- Remote settings (phone): scalar options and plain string lists.
  sbSettings.register('giveaway', {
    fields: () => [
      { kind: 'toggle', key: 'botsOnly', label: 'Seulement les messages de bots', labelEn: 'Bot messages only' },
      { kind: 'toggle', key: 'requireButton', label: 'Exiger un bouton', labelEn: 'Require a button' },
      { kind: 'toggle', key: 'reactFallback', label: 'Réagir s’il n’y a pas de bouton', labelEn: 'React when there is no button' },
      { kind: 'number', key: 'minDelay', label: 'Attente minimale (s)', labelEn: 'Minimum wait (s)', min: 2, max: 600, step: 1 },
      { kind: 'number', key: 'maxDelay', label: 'Attente maximale (s)', labelEn: 'Maximum wait (s)', min: 2, max: 600, step: 1 },
      { kind: 'list', key: 'keywords', label: 'Mots-clés de giveaway', labelEn: 'Giveaway keywords', itemMax: 100, maxItems: 200, placeholder: 'giveaway' },
      { kind: 'list', key: 'blacklist', label: 'Mots à éviter', labelEn: 'Words to avoid', itemMax: 100, maxItems: 200, placeholder: 'mot' },
      { kind: 'list', key: 'guildIds', label: 'Serveurs autorisés (ID)', labelEn: 'Allowed servers (ID)', hint: 'Vide = tous.', hintEn: 'Empty = all.', itemMax: 25, maxItems: 200, placeholder: 'ID du serveur' },
      { kind: 'list', key: 'channelIds', label: 'Salons autorisés (ID)', labelEn: 'Allowed channels (ID)', hint: 'Vide = tous.', hintEn: 'Empty = all.', itemMax: 25, maxItems: 200, placeholder: 'ID du salon' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { botsOnly: c.botsOnly, requireButton: c.requireButton, reactFallback: c.reactFallback, minDelay: c.minDelay, maxDelay: c.maxDelay, keywords: c.keywords, blacklist: c.blacklist, guildIds: c.guildIds, channelIds: c.channelIds }
    },
    setValue: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<GwConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(store.getConfig(accountId))
      if (accountId === currentId()) send(state())
    }
  })

  return () => {
    sbSettings.unregister('giveaway')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(GW.getState)
    ipcMain.removeHandler(GW.setAccount)
    ipcMain.removeHandler(GW.connect)
    ipcMain.removeHandler(GW.disconnect)
    ipcMain.removeHandler(GW.setEnabled)
    ipcMain.removeHandler(GW.setConfig)
    ipcMain.removeHandler(GW.reset)
    ipcMain.removeHandler(GW.clearLog)
  }
}
