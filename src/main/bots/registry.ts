import { EventEmitter } from 'node:events'
import type { BhLink } from '@shared/bots'
import { BOT_MODULE_IDS, type BotModule, type BotModuleId } from '@shared/botmodules'

/**
 * The bot modules the Bot Hub can switch on and off, bot by bot (and the phone
 * remote as a whole). Each one
 * registers itself here at setup and keeps its own settings and switches.
 */
export interface BotModuleEntry {
  id: BotModuleId
  /** The whole module, for the phone remote. */
  get: () => { enabled: boolean; link: BhLink }
  setEnabled: (on: boolean) => Promise<void> | void
  of: (botId: string) => BotModule
  setBot: (botId: string, on: boolean) => Promise<void> | void
}

class BotRegistry extends EventEmitter {
  private entries = new Map<BotModuleId, BotModuleEntry>()

  register(entry: BotModuleEntry): void {
    this.entries.set(entry.id, entry)
    this.emit('change')
  }

  unregister(id: BotModuleId): void {
    if (this.entries.delete(id)) this.emit('change')
  }

  list(): { id: BotModuleId; nameKey: string; enabled: boolean; link: BhLink }[] {
    return BOT_MODULE_IDS.flatMap((id) => {
      const e = this.entries.get(id)
      return e ? { id, nameKey: `mod.${id}.name`, ...e.get() } : []
    })
  }

  async setEnabled(id: string, on: boolean): Promise<void> {
    const e = this.entries.get(id as BotModuleId)
    if (!e) return
    await e.setEnabled(on)
    this.emit('change')
  }

  modulesOf(botId: string): BotModule[] {
    return BOT_MODULE_IDS.flatMap((id) => this.entries.get(id)?.of(botId) ?? [])
  }

  async setBot(id: string, botId: string, on: boolean): Promise<void> {
    const e = this.entries.get(id as BotModuleId)
    if (!e) return
    await e.setBot(botId, on)
    this.emit('change')
  }

  /** A script calls this after its own status changed, to refresh the panel. */
  touch(): void {
    this.emit('change')
  }
}

export const botRegistry = new BotRegistry()
export default botRegistry
