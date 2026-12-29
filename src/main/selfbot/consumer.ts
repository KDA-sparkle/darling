import { hub, type HubLink } from './hub'
import { registry } from './registry'
import { listEntries, revealEntry } from '../vault'
import type { SbActivity } from '@shared/selfbot'

/** A driver that can take a shared client in and let it go without killing it. */
interface ClientDriver {
  useClient(client: unknown): void
  dropClient(): void
}

interface ConsumerOpts {
  /** Stable feature id, also the hub consumer id (e.g. 'reactlogger'). */
  id: string
  /** i18n key for the panel's display name. */
  nameKey: string
  driver: ClientDriver
  getAccountId: () => string | null
  /** Persist a new account id (called by the panel / page). */
  setAccountId: (id: string | null) => void
  /** Pushed whenever this feature's link/tag/error changes. */
  onStatus: (link: HubLink, tag: string | null, error: string | null) => void
  /**
   * Called when the PANEL toggle flips this feature on/off (not when the
   * feature's own page connects/disconnects). Lets a feature with an internal
   * "running" flag or a start()/stop() step turn itself fully on when the hub
   * switches it on, and off when switched off. Optional.
   */
  onActiveChange?: (on: boolean) => void
  /**
   * Optional: a short per-account activity summary for the account the feature
   * is currently pointed at, shown in the hub (Phase 2 / T2.4). Return null when
   * there is nothing to show.
   */
  getActivity?: () => SbActivity | null
}

export interface SelfbotConsumer {
  connect: () => Promise<void>
  disconnect: () => void
  setAccount: (id: string | null) => void
  isActive: () => boolean
  dispose: () => void
}

/**
 * Wires a hub-ready driver to the shared connection hub and registers it as a
 * switchable feature in the Selfbot panel. "Active" means the user turned the
 * feature on: it then holds a reference on the account's shared login and keeps
 * its listeners attached. Turning it off detaches and releases, without
 * disturbing the other features sharing that same login.
 */
export function makeConsumer(opts: ConsumerOpts): SelfbotConsumer {
  let active = false
  let link: HubLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  // The shared client this driver is currently attached to, so we can follow
  // the account onto a NEW client after the hub silently reconnects it.
  let attached: unknown = null
  // Our connect failed for a passing reason: we hold on while the hub retries.
  let waiting = false

  const publish = (): void => {
    opts.onStatus(link, tag, error)
    registry.touch()
  }

  const mirror = (): void => {
    const accId = opts.getAccountId()
    if (active && accId) {
      const s = hub.statusOf(accId)
      link = s.link
      tag = s.tag
      error = s.error
    } else {
      link = 'offline'
      tag = null
      error = null
    }
    publish()
  }

  // Follow the shared login across state changes: when it reconnects (possibly
  // onto a NEW client after a silent token heal), re-attach the driver; when it
  // drops, let go. This is what makes a healed login keep working untouched.
  const onHubChange = (): void => {
    if (!active) return
    const accId = opts.getAccountId()
    if (!accId) return
    const s = hub.statusOf(accId)
    if (s.link === 'online') {
      const client = hub.get(accId)
      if (client && client !== attached) {
        opts.driver.useClient(client)
        attached = client
        if (waiting) {
          waiting = false
          opts.onActiveChange?.(true)
        }
      }
    } else if (attached) {
      opts.driver.dropClient()
      attached = null
    } else if (waiting && s.link === 'error' && !hub.retryPending(accId)) {
      giveUp(accId, s.error)
      return
    }
    mirror()
  }
  hub.on('change', onHubChange)

  // No further try is planned: let go, and keep the reason on screen.
  const giveUp = (accId: string, why: string | null): void => {
    waiting = false
    active = false
    hub.release(accId, opts.id)
    link = 'error'
    tag = null
    error = why
    publish()
  }

  const connect = async (): Promise<void> => {
    const accId = opts.getAccountId()
    if (!accId || !listEntries().some((e) => e.id === accId)) {
      active = false
      link = 'error'
      tag = null
      error = 'aucun-compte'
      publish()
      return
    }
    const token = revealEntry(accId)
    if (!token) {
      active = false
      link = 'error'
      tag = null
      error = 'token-introuvable'
      publish()
      return
    }
    active = true
    waiting = false
    link = 'connecting'
    error = null
    tag = null
    publish()
    const r = await hub.acquire(accId, opts.id, token)
    // turned off, or moved to another account, while logging in
    if (!active || opts.getAccountId() !== accId) return
    if (r.ok && r.client) {
      opts.driver.useClient(r.client)
      attached = r.client
    } else if (r.retrying) {
      waiting = true
    } else {
      giveUp(accId, r.error ?? null)
      return
    }
    mirror()
  }

  const disconnect = (): void => {
    const accId = opts.getAccountId()
    opts.driver.dropClient()
    attached = null
    waiting = false
    active = false
    if (accId) hub.release(accId, opts.id)
    mirror()
  }

  const setAccount = (id: string | null): void => {
    const wasActive = active
    if (wasActive) disconnect()
    opts.setAccountId(id)
    // Keep a running script running: move it onto the new account instead of
    // just switching it off. (Used when the hub switches the active account.)
    if (wasActive) void connect()
    else mirror()
  }

  registry.register({
    id: opts.id,
    nameKey: opts.nameKey,
    get: () => ({
      id: opts.id,
      nameKey: opts.nameKey,
      accountId: opts.getAccountId(),
      enabled: active,
      link,
      tag,
      error,
      activity: opts.getActivity?.() ?? null
    }),
    setEnabled: async (on: boolean) => {
      if (on) {
        await connect()
        if (active && !waiting) opts.onActiveChange?.(true)
      } else {
        opts.onActiveChange?.(false)
        disconnect()
      }
    },
    setAccount
  })

  const dispose = (): void => {
    hub.off('change', onHubChange)
    disconnect()
    registry.unregister(opts.id)
  }

  return { connect, disconnect, setAccount, isActive: () => active, dispose }
}
