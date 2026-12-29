import { hub, type HubLink } from './hub'
import { registry, type SbPerAccountState } from './registry'
import { listEntries, revealEntry } from '../vault'
import type { SbActivity } from '@shared/selfbot'
import type { PerAccountStore } from './perAccountStore'

/** A driver that can take a shared client in and let it go without killing it. */
interface ClientDriver {
  useClient(client: unknown): void
  dropClient(): void
}

interface MultiConsumerOpts<C> {
  /** Stable feature id, also the hub consumer id (e.g. 'giveaway'). */
  id: string
  /** i18n key for the panel's display name. */
  nameKey: string
  /** The module's per-account store (enabled flag is read/written here). */
  store: PerAccountStore<C>
  /**
   * Build a fresh hub-ready driver bound to ONE account. Attach the driver's
   * listeners here, keyed by `accountId`, so each running account has its own
   * driver and its own counters. Called once each time an account turns on.
   */
  createDriver: (accountId: string) => ClientDriver
  /** The user turned the account on or off, whether or not the login then works. */
  onChoice?: (accountId: string, on: boolean) => void
  /**
   * Right after this account's driver receives its shared client: a good place
   * to push the account's saved config into the driver.
   */
  onAttach?: (accountId: string, driver: ClientDriver) => void
  /**
   * When this account's feature turns fully on (true) or off (false). Lets a
   * driver with an internal running flag or a start()/stop() step react.
   */
  onActiveChange?: (accountId: string, driver: ClientDriver, on: boolean) => void
  /** This account's driver is being torn down: clear timers, detach, etc. */
  onDispose?: (accountId: string, driver: ClientDriver) => void
  /** This account's link/tag/error changed: refresh the module's own page. */
  onStatus?: (accountId: string, link: HubLink, tag: string | null, error: string | null) => void
  /** A short per-account activity summary for the hub chip. */
  getActivity?: (accountId: string, driver: ClientDriver) => SbActivity | null
}

export interface MultiConsumer {
  /** The live driver for an account, or null when that account is not running. */
  driverFor(accountId: string | null): ClientDriver | null
  /** The live link/tag/error for an account (offline when not running). */
  statusFor(accountId: string | null): { link: HubLink; tag: string | null; error: string | null }
  /** True when the feature is on for that account. */
  isActiveFor(accountId: string | null): boolean
  /** Turn the feature on/off for ONE account (persists the enabled flag). */
  setEnabledFor(accountId: string | null, on: boolean): Promise<void>
  /** Resume every account whose saved slice is enabled (call once at setup). */
  resumeSaved(): Promise<void>
  /** Ask the panel to re-read this feature (e.g. after a counter changed). */
  refresh(): void
  dispose(): void
}

interface Live {
  driver: ClientDriver
  link: HubLink
  tag: string | null
  error: string | null
  /** Shared client this account's driver is attached to, so it can follow the
   *  account onto a NEW client after a silent token heal. */
  attached: unknown
  /** The login failed for a passing reason: we hold on while the hub retries. */
  waiting: boolean
}

const OFFLINE = { link: 'offline' as HubLink, tag: null, error: null }

/**
 * Like makeConsumer, but runs the feature on SEVERAL accounts at once (hub
 * rework, Phase 3). Each enabled account gets its own driver and its own shared
 * login through the hub; the accounts are independent, so switching which
 * account the panel shows never stops the others. The module provides a driver
 * factory instead of a single driver, and keeps its counters keyed by account.
 */
export function makeMultiConsumer<C>(opts: MultiConsumerOpts<C>): MultiConsumer {
  const live = new Map<string, Live>()

  const publish = (): void => registry.touch()

  const emitStatus = (id: string, L: Live): void => {
    opts.onStatus?.(id, L.link, L.tag, L.error)
    publish()
  }

  const start = async (id: string): Promise<void> => {
    if (!id) return
    if (!listEntries().some((e) => e.id === id)) return
    let L = live.get(id)
    if (!L) {
      L = { driver: opts.createDriver(id), link: 'offline', tag: null, error: null, attached: null, waiting: false }
      live.set(id, L)
    }
    const token = revealEntry(id)
    if (!token) {
      L.link = 'error'
      L.tag = null
      L.error = 'token-introuvable'
      emitStatus(id, L)
      return
    }
    L.link = 'connecting'
    L.tag = null
    L.error = null
    L.waiting = false
    emitStatus(id, L)
    const r = await hub.acquire(id, opts.id, token)
    const cur = live.get(id)
    // Torn down (disabled) while connecting: don't attach a ghost.
    if (!cur || cur !== L) {
      // A newer start() owns the hold when an entry exists: releasing would drop it.
      if (r.ok && !cur) hub.release(id, opts.id)
      return
    }
    if (r.ok && r.client) {
      L.driver.useClient(r.client)
      L.attached = r.client
      opts.onAttach?.(id, L.driver)
      opts.onActiveChange?.(id, L.driver, true)
      const s = hub.statusOf(id)
      L.link = s.link
      L.tag = s.tag
      L.error = s.error
    } else if (r.retrying) {
      const s = hub.statusOf(id)
      L.waiting = true
      L.link = s.link
      L.tag = null
      L.error = s.error
    } else {
      hub.release(id, opts.id)
      L.link = 'error'
      L.tag = null
      L.error = r.error ?? 'connexion échouée'
    }
    emitStatus(id, L)
  }

  const stop = (id: string): void => {
    const L = live.get(id)
    if (!L) return
    try {
      opts.onActiveChange?.(id, L.driver, false)
    } catch {
      /* noop */
    }
    L.driver.dropClient()
    hub.release(id, opts.id)
    opts.onDispose?.(id, L.driver)
    live.delete(id)
    opts.onStatus?.(id, 'offline', null, null)
    publish()
  }

  // If a shared login drops (torn down elsewhere, or Discord dropped it), stop
  // pretending the affected accounts are attached.
  const onHubChange = (): void => {
    let changed = false
    for (const [id, L] of live) {
      const s = hub.statusOf(id)
      if (s.link === 'online') {
        // Reconnected, maybe onto a NEW client after a silent heal: follow it.
        const client = hub.get(id)
        if (client && client !== L.attached) {
          L.driver.useClient(client)
          L.attached = client
          opts.onAttach?.(id, L.driver)
          if (L.waiting) {
            L.waiting = false
            opts.onActiveChange?.(id, L.driver, true)
          }
        }
      } else if (L.attached) {
        L.driver.dropClient()
        L.attached = null
      }
      // we let this login go after a failure: its reason stays on screen
      if (s.link === 'offline' && L.link === 'error') continue
      const spent = L.waiting && s.link === 'error' && !hub.retryPending(id)
      if (s.link !== L.link || s.tag !== L.tag || s.error !== L.error) {
        L.link = s.link
        L.tag = s.tag
        L.error = s.error
        opts.onStatus?.(id, L.link, L.tag, L.error)
        changed = true
      }
      // no further try is planned: let go, as after any failed login
      if (spent) {
        L.waiting = false
        hub.release(id, opts.id)
      }
    }
    if (changed) publish()
  }
  hub.on('change', onHubChange)

  registry.register({
    id: opts.id,
    nameKey: opts.nameKey,
    get: () => {
      const accounts: SbPerAccountState[] = []
      for (const [id, L] of live) {
        accounts.push({
          accountId: id,
          enabled: true,
          link: L.link,
          tag: L.tag,
          error: L.error,
          activity: opts.getActivity?.(id, L.driver) ?? null
        })
      }
      const sel = opts.store.getCurrentAccountId()
      const selL = sel ? live.get(sel) : null
      return {
        id: opts.id,
        nameKey: opts.nameKey,
        accountId: sel,
        enabled: !!selL,
        link: selL ? selL.link : 'offline',
        tag: selL ? selL.tag : null,
        error: selL ? selL.error : null,
        activity: sel && selL ? opts.getActivity?.(sel, selL.driver) ?? null : null,
        accounts
      }
    },
    // Legacy single-account entry points fall back to the selected account.
    setEnabled: (on) => setEnabledFor(opts.store.getCurrentAccountId(), on),
    setAccount: (id) => opts.store.setCurrentAccountId(id),
    setEnabledFor: (id, on) => setEnabledFor(id, on)
  })

  async function setEnabledFor(accountId: string | null, on: boolean): Promise<void> {
    if (!accountId) return
    opts.store.setEnabled(accountId, on)
    opts.onChoice?.(accountId, on)
    if (on) await start(accountId)
    else stop(accountId)
  }

  const resumeSaved = async (): Promise<void> => {
    for (const id of opts.store.accountIds()) {
      if (opts.store.getEnabled(id) && listEntries().some((e) => e.id === id)) await start(id)
    }
  }

  const dispose = (): void => {
    hub.off('change', onHubChange)
    for (const id of Array.from(live.keys())) {
      const L = live.get(id)
      if (!L) continue
      try {
        opts.onActiveChange?.(id, L.driver, false)
      } catch {
        /* noop */
      }
      L.driver.dropClient()
      hub.release(id, opts.id)
      opts.onDispose?.(id, L.driver)
      live.delete(id)
    }
    registry.unregister(opts.id)
  }

  return {
    driverFor: (id) => (id ? live.get(id)?.driver ?? null : null),
    statusFor: (id) => {
      const L = id ? live.get(id) : null
      return L ? { link: L.link, tag: L.tag, error: L.error } : OFFLINE
    },
    isActiveFor: (id) => (id ? live.has(id) : false),
    setEnabledFor,
    resumeSaved,
    refresh: publish,
    dispose
  }
}
