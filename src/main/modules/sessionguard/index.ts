import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import {
  SG,
  SG_DEFAULT_CONFIG,
  type SgAccountRef,
  type SgConfig,
  type SgHistory,
  type SgLink,
  type SgLog,
  type SgSession,
  type SgState
} from '@shared/sessionguard'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { registerRemoteSettings } from '../../selfbot/remoteSettings'
import SessionGuardDriver from './sessionguard.js'

const flog = moduleLog('sessionguard')
const MAX_LOGS = 80
const MAX_HISTORY = 40

interface StatusEvent {
  link: SgLink
  tag: string | null
  error: string | null
}
interface DriverSession {
  hash: string
  platform: string
  os: string
  location: string
  client: string
  lastUsed: string
  current: boolean
  trusted: boolean
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setGuard(enforce: boolean, interval: number, trusted: string[]): void
  setEnabled(on: boolean): void
  disconnect(): void
  listSessions(): Promise<void>
  completeMfa(code: string): Promise<boolean>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: SgLog) => void): void
  on(event: 'sessions', cb: (s: DriverSession[]) => void): void
  on(event: 'history', cb: (h: SgHistory) => void): void
  on(event: 'baseline', cb: (hashes: string[]) => void): void
  on(event: 'mfa', cb: (pending: boolean) => void): void
  on(event: 'autoDisabled', cb: () => void): void
}

// What the per-account store keeps for each account: session hashes are
// account-specific, so the trusted list and history live with the config.
// `guardOn` is the guard-loop toggle (was the legacy top-level `enabled`); the
// store's own per-account enabled flag now means "this account is connected".
interface Stored {
  config: SgConfig
  trusted: string[]
  history: SgHistory[]
  guardOn: boolean
}

const STORED_DEFAULT = (): Stored => ({ config: { ...SG_DEFAULT_CONFIG }, trusted: [], history: [], guardOn: false })

function sanitizeStored(c: Stored): Stored {
  const config = { ...SG_DEFAULT_CONFIG, ...(c.config && typeof c.config === 'object' ? c.config : {}) }
  config.interval = Math.max(10, Number(config.interval) || 10)
  return {
    config,
    trusted: Array.isArray(c.trusted) ? c.trusted.filter((x: unknown) => typeof x === 'string') : [],
    history: Array.isArray(c.history) ? c.history.slice(0, MAX_HISTORY) : [],
    guardOn: c.guardOn === true
  }
}

export function setupSessionGuard(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'sessionguard')
  const file = join(dir, 'config.json')

  // Legacy flat file { accountId, enabled, config, trusted, history }: read it
  // before the store (whose own migration only knows `config`) and seed it.
  let legacy: { id: string; enabled: boolean; stored: Stored } | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && !raw.accounts && typeof raw.accountId === 'string') {
        legacy = {
          id: raw.accountId,
          enabled: raw.enabled === true,
          stored: sanitizeStored({
            config: raw.config,
            trusted: raw.trusted,
            history: raw.history,
            guardOn: raw.enabled === true
          })
        }
      }
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }

  // Per-account config + enabled (hub rework, Option B): each account keeps its
  // own guard settings, trusted sessions and history.
  const store = createPerAccountStore<Stored>({
    module: 'sessionguard',
    defaults: STORED_DEFAULT(),
    sanitize: sanitizeStored
  })
  if (legacy) {
    store.setConfig(legacy.id, legacy.stored)
    store.setEnabled(legacy.id, legacy.enabled)
    flog.info('ancienne config reprise sur son compte')
  }

  const currentId = (): string | null => store.getCurrentAccountId()
  const cur = (): Stored => store.getConfig(currentId())
  const patchCur = (p: Partial<Stored>): Stored => store.patchConfig(currentId(), p)

  // Live sessions, pending 2FA and logs kept per account, so every connected
  // account guards its own login at once (hub rework, Phase 3).
  const sessionsByAcct = new Map<string, SgSession[]>()
  const sessionsFor = (id: string | null): SgSession[] => (id ? sessionsByAcct.get(id) ?? [] : [])
  const pendingMfaByAcct = new Map<string, boolean>()
  const pendingFor = (id: string | null): boolean => (id ? pendingMfaByAcct.get(id) === true : false)
  const logsByAcct = new Map<string, SgLog[]>()
  const logsFor = (id: string | null): SgLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  // Push this account's saved guard settings into its live driver.
  const syncGuardFor = (id: string | null): void => {
    if (!id) return
    const c = store.getConfig(id)
    ;(multi.driverFor(id) as DriverLike | null)?.setGuard(c.config.enforce, c.config.interval, c.trusted)
  }

  const accounts = (): SgAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): SgState => {
    const id = currentId()
    const st = multi.statusFor(id)
    const c = store.getConfig(id)
    return {
      link: st.link as SgLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: c.guardOn,
      config: c.config,
      trusted: c.trusted,
      sessions: sessionsFor(id),
      history: c.history,
      pendingMfa: pendingFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(SG.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (SessionGuardDriver as unknown as { new (): DriverLike })()
    driver.on('sessions', (list) => {
      const trusted = store.getConfig(id).trusted
      sessionsByAcct.set(id, list.map((s) => ({ ...s, trusted: s.current || trusted.includes(s.hash) })))
      sendIfSelected(id)
    })
    driver.on('history', (h) => {
      store.patchConfig(id, { history: [h, ...store.getConfig(id).history].slice(0, MAX_HISTORY) })
      sendIfSelected(id)
    })
    driver.on('baseline', (hashes) => {
      const set = new Set([...store.getConfig(id).trusted, ...hashes])
      store.patchConfig(id, { trusted: [...set] })
      syncGuardFor(id)
      sendIfSelected(id)
    })
    driver.on('mfa', (p) => {
      pendingMfaByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('autoDisabled', () => {
      store.patchConfig(id, { guardOn: false })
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

  const multi = makeMultiConsumer<Stored>({
    id: 'sessionguard',
    nameKey: 'mod.sessionguard.name',
    store,
    createDriver,
    // On attach, load this account's guard settings and arm the loop if its
    // guard toggle was left on.
    onAttach: (id, driver) => {
      const c = store.getConfig(id)
      ;(driver as DriverLike).setGuard(c.config.enforce, c.config.interval, c.trusted)
      ;(driver as DriverLike).setEnabled(c.guardOn)
    },
    onDispose: (id) => {
      sessionsByAcct.delete(id)
      pendingMfaByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(SG.getState, (): SgState => state())
  ipcMain.handle(SG.setAccount, (_e, id: string | null): SgState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(SG.connect, async (): Promise<SgState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(SG.disconnect, (): SgState => {
    const id = currentId()
    void multi.setEnabledFor(id, false)
    if (id) sessionsByAcct.set(id, [])
    return state()
  })
  ipcMain.handle(SG.setEnabled, (_e, on: boolean): SgState => {
    // The guard-loop toggle, independent from the connection.
    const id = currentId()
    store.patchConfig(id, { guardOn: !!on })
    syncGuardFor(id)
    ;(multi.driverFor(id) as DriverLike | null)?.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(SG.setConfig, (_e, patch: Partial<SgConfig>): SgState => {
    patchCur({ config: { ...cur().config, ...(patch || {}) } })
    syncGuardFor(currentId())
    push()
    return state()
  })
  ipcMain.handle(SG.listSessions, async (): Promise<SgState> => {
    await (multi.driverFor(currentId()) as DriverLike | null)?.listSessions()
    return state()
  })
  ipcMain.handle(SG.trust, (_e, hash: string): SgState => {
    const id = currentId()
    const trusted = cur().trusted
    if (hash && !trusted.includes(hash)) {
      patchCur({ trusted: [...trusted, hash] })
      syncGuardFor(id)
    }
    sessionsByAcct.set(id ?? '', sessionsFor(id).map((s) => (s.hash === hash ? { ...s, trusted: true } : s)))
    push()
    return state()
  })
  ipcMain.handle(SG.untrust, (_e, hash: string): SgState => {
    const id = currentId()
    patchCur({ trusted: cur().trusted.filter((h) => h !== hash) })
    syncGuardFor(id)
    sessionsByAcct.set(id ?? '', sessionsFor(id).map((s) => (s.hash === hash ? { ...s, trusted: s.current } : s)))
    push()
    return state()
  })
  ipcMain.handle(SG.trustAll, (): SgState => {
    const id = currentId()
    const set = new Set([...cur().trusted, ...sessionsFor(id).filter((s) => !s.current).map((s) => s.hash)])
    patchCur({ trusted: [...set] })
    syncGuardFor(id)
    sessionsByAcct.set(id ?? '', sessionsFor(id).map((s) => ({ ...s, trusted: true })))
    push()
    return state()
  })
  ipcMain.handle(SG.untrustAll, (): SgState => {
    const id = currentId()
    patchCur({ trusted: [] })
    syncGuardFor(id)
    sessionsByAcct.set(id ?? '', sessionsFor(id).map((s) => ({ ...s, trusted: s.current })))
    push()
    return state()
  })
  ipcMain.handle(SG.submitMfa, async (_e, code: string): Promise<SgState> => {
    await (multi.driverFor(currentId()) as DriverLike | null)?.completeMfa(code)
    return state()
  })
  ipcMain.handle(SG.clearHistory, (): SgState => {
    patchCur({ history: [] })
    push()
    return state()
  })
  ipcMain.handle(SG.clearLog, (): SgState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module Session Guard prêt (multi-comptes)')

  // Phone Link: the scalar settings the phone can edit for one account.
  // Lists stay on the PC page.
  const stopRemoteSettings = registerRemoteSettings('sessionguard', {
    fields: [
      { kind: 'toggle', key: 'enforce', label: 'Déconnecter les sessions inconnues', labelEn: 'Log unknown sessions out', hint: 'Désactivé : alerte seulement.', hintEn: 'Off: alert only.' },
      { kind: 'number', key: 'interval', label: 'Vérifier toutes les (s)', labelEn: 'Check every (s)', min: 10, max: 3600, step: 1 }
    ],
    read: (accountId) => store.getConfig(accountId).config,
    apply: (accountId, key, value) => {
      const s = store.getConfig(accountId)
      store.patchConfig(accountId, { config: { ...s.config, [key]: value } as SgConfig })
      syncGuardFor(accountId)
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
    for (const ch of Object.values(SG)) {
      if (ch !== SG.event) ipcMain.removeHandler(ch)
    }
  }
}
