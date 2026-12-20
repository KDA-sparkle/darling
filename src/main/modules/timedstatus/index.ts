import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { TST, type TstAccountRef, type TstConfig, type TstLink, type TstRule, type TstState, type TstStatus } from '@shared/timedstatus'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import TimedStatusDriver from './rotate.js'

const flog = moduleLog('timedstatus')
const MAX_LOGS = 60
const VALID_STATUS: TstStatus[] = ['online', 'idle', 'dnd', 'invisible']
const HHMM_RE = /^(\d{1,2}):(\d{2})$/

const DEFAULT_CONFIG: TstConfig = { enabled: true, fallback: 'online', rules: [] }

interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  disconnect(): void
  setConfig(patch: Partial<TstConfig>): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'applied', cb: (s: TstStatus) => void): void
}

function validRule(start: string, end: string, status: string): boolean {
  return HHMM_RE.test(String(start)) && HHMM_RE.test(String(end)) && VALID_STATUS.includes(status as TstStatus)
}

function sanitize(c: TstConfig): TstConfig {
  const rules = Array.isArray(c.rules)
    ? c.rules.filter((r) => r && validRule(r.start, r.end, r.status)).map((r) => ({ id: String(r.id || randomUUID()), start: String(r.start), end: String(r.end), status: r.status }))
    : []
  return {
    enabled: c.enabled !== false,
    fallback: VALID_STATUS.includes(c.fallback) ? c.fallback : 'online',
    rules
  }
}

export function setupTimedStatus(getWindow: () => BrowserWindow | null): () => void {
  const file = join(app.getPath('userData'), 'timedstatus', 'config.json')

  // Legacy flat file { accountId, config }: read it before the store (whose own
  // migration only knows a top-level `config`) and seed it onto its account.
  let legacy: { id: string | null; config: TstConfig } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && typeof raw === 'object' && !raw.accounts && (typeof raw.accountId === 'string' || raw.config)) {
        legacy = {
          id: typeof raw.accountId === 'string' ? raw.accountId : null,
          config: sanitize({ ...DEFAULT_CONFIG, ...(raw.config && typeof raw.config === 'object' ? raw.config : {}) })
        }
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Per-account config (hub rework, Option B): each account keeps its own rules,
  // fallback and on/off flag. config.enabled is the source of truth; the store's
  // per-account enabled flag mirrors it.
  const store = createPerAccountStore<TstConfig>({
    module: 'timedstatus',
    defaults: { ...DEFAULT_CONFIG },
    sanitize
  })
  if (legacy && legacy.id) {
    store.setConfig(legacy.id, legacy.config)
    store.setEnabled(legacy.id, legacy.config.enabled !== false)
    flog.info('ancienne config reprise sur son compte')
  }
  // Mirror config.enabled into the store's per-account enabled flag once.
  for (const id of store.accountIds()) {
    const on = store.getConfig(id).enabled !== false
    if (store.getEnabled(id) !== on) store.setEnabled(id, on)
  }

  const currentId = (): string | null => store.getCurrentAccountId()

  // Live applied status + logs, kept per account.
  const statusByAcct = new Map<string, TstStatus | null>()
  const statusFor = (id: string | null): TstStatus | null => (id ? statusByAcct.get(id) ?? null : null)
  const logsByAcct = new Map<string, TstState['logs']>()
  const logsFor = (id: string | null): TstState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): TstAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TstState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as TstLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      currentStatus: statusFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(TST.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (TimedStatusDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('applied', (s) => {
      statusByAcct.set(id, s)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<TstConfig>({
    id: 'timedstatus',
    nameKey: 'mod.timedstatus.name',
    store,
    createDriver,
    // config.enabled is the driver's source of truth: keep it true while running.
    onAttach: (id, driver) => (driver as DriverLike).setConfig({ ...store.getConfig(id), enabled: true }),
    onActiveChange: (id, driver, on) => {
      store.patchConfig(id, { enabled: on })
      ;(driver as DriverLike).setConfig(store.getConfig(id))
    },
    onDispose: (id) => statusByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') statusByAcct.set(id, null)
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // Apply the current account's config to its live driver, if running.
  const applyLive = (id: string | null): void => {
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(store.getConfig(id))
  }

  ipcMain.handle(TST.getState, (): TstState => state())
  ipcMain.handle(TST.setAccount, (_e, id: string | null): TstState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(TST.setConfig, async (_e, patch: Partial<TstConfig>): Promise<TstState> => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    if (patch && 'enabled' in patch) {
      await multi.setEnabledFor(id, next.enabled !== false)
    } else {
      applyLive(id)
    }
    return state()
  })
  ipcMain.handle(TST.connect, async (): Promise<TstState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(TST.disconnect, (): TstState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(TST.addRule, (_e, rule: Omit<TstRule, 'id'>): TstState => {
    const start = String(rule?.start || '')
    const end = String(rule?.end || '')
    const status = String(rule?.status || '')
    if (validRule(start, end, status)) {
      const id = currentId()
      const full: TstRule = { id: randomUUID(), start, end, status: status as TstStatus }
      store.patchConfig(id, { rules: [...store.getConfig(id).rules, full] })
      applyLive(id)
    }
    return state()
  })
  ipcMain.handle(TST.removeRule, (_e, id: string): TstState => {
    const cur = currentId()
    store.patchConfig(cur, { rules: store.getConfig(cur).rules.filter((r) => r.id !== id) })
    applyLive(cur)
    return state()
  })
  ipcMain.handle(TST.clearLog, (): TstState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Timed Status prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('timedstatus', {
    fields: [
      { kind: 'select', key: 'fallback', label: 'Statut hors des créneaux', labelEn: 'Status outside the slots', options: [{ value: 'online', label: 'En ligne', labelEn: 'Online' }, { value: 'idle', label: 'Absent', labelEn: 'Idle' }, { value: 'dnd', label: 'Ne pas déranger', labelEn: 'Do not disturb' }, { value: 'invisible', label: 'Invisible', labelEn: 'Invisible' }] }
    ],
    read: (accountId) => store.getConfig(accountId),
    apply: (accountId, key, value) => {
      store.patchConfig(accountId, { [key]: value } as Partial<TstConfig>)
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
    ipcMain.removeHandler(TST.getState)
    ipcMain.removeHandler(TST.setAccount)
    ipcMain.removeHandler(TST.setConfig)
    ipcMain.removeHandler(TST.connect)
    ipcMain.removeHandler(TST.disconnect)
    ipcMain.removeHandler(TST.addRule)
    ipcMain.removeHandler(TST.removeRule)
    ipcMain.removeHandler(TST.clearLog)
  }
}
