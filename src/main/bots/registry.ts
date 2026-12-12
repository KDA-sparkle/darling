import { EventEmitter } from 'node:events'
import type { BhLink } from '@shared/bots'

/**
 * The list of bot scripts the Bot Hub can switch on and off. Each migrated bot
 * module registers itself here at setup; the panel reads the list and flips a
 * script on/off through this registry, so there is one control surface for all
 * the bots. A script keeps its own page for detailed config; this only covers
 * the global on/off and a coarse live status.
 */
export interface BhFeatureState {
  id: string
  nameKey: string
  enabled: boolean
  link: BhLink
  detail: string | null
}

export interface BhFeatureEntry {
  id: string
  nameKey: string
  get: () => BhFeatureState
  setEnabled: (on: boolean) => Promise<void> | void
}

class BotRegistry extends EventEmitter {
  private entries = new Map<string, BhFeatureEntry>()

  register(entry: BhFeatureEntry): void {
    this.entries.set(entry.id, entry)
    this.emit('change')
  }

  unregister(id: string): void {
    if (this.entries.delete(id)) this.emit('change')
  }

  list(): BhFeatureState[] {
    return Array.from(this.entries.values()).map((e) => e.get())
  }

  async setEnabled(id: string, on: boolean): Promise<void> {
    const e = this.entries.get(id)
    if (!e) return
    await e.setEnabled(on)
    this.emit('change')
  }

  /** A script calls this after its own status changed, to refresh the panel. */
  touch(): void {
    this.emit('change')
  }
}

export const botRegistry = new BotRegistry()
export default botRegistry
