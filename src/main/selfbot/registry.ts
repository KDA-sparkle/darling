import { EventEmitter } from 'node:events'
import type { HubLink } from './hub'
import type { SbActivity } from '@shared/selfbot'

/**
 * A central list of the selfbot features the Selfbot panel can switch on and
 * off. Each migrated module registers itself here at setup; the panel reads the
 * list, flips features on/off and repoints them at a vault account, all through
 * this registry, so there is one control surface for the whole selfbot. A
 * feature keeps its own page for detailed config; this only covers account,
 * on/off and live status.
 */
export interface SbFeatureState {
  id: string
  /** i18n key for the display name, e.g. 'mod.reactlogger.name'. */
  nameKey: string
  accountId: string | null
  /** The user wants this feature running. */
  enabled: boolean
  link: HubLink
  tag: string | null
  error: string | null
  /** Optional per-account activity summary for the active account. */
  activity?: SbActivity | null
}

export interface SbFeatureEntry {
  id: string
  nameKey: string
  get: () => SbFeatureState
  setEnabled: (on: boolean) => Promise<void> | void
  setAccount: (accountId: string | null) => void
}

class SelfbotRegistry extends EventEmitter {
  private entries = new Map<string, SbFeatureEntry>()

  register(entry: SbFeatureEntry): void {
    this.entries.set(entry.id, entry)
    this.emit('change')
  }

  unregister(id: string): void {
    if (this.entries.delete(id)) this.emit('change')
  }

  list(): SbFeatureState[] {
    return Array.from(this.entries.values()).map((e) => e.get())
  }

  async setEnabled(id: string, on: boolean): Promise<void> {
    const e = this.entries.get(id)
    if (!e) return
    await e.setEnabled(on)
    this.emit('change')
  }

  setAccount(id: string, accountId: string | null): void {
    const e = this.entries.get(id)
    if (!e) return
    e.setAccount(accountId)
    this.emit('change')
  }

  /** A feature calls this after its own status changed, to refresh the panel. */
  touch(): void {
    this.emit('change')
  }
}

export const registry = new SelfbotRegistry()
export default registry
