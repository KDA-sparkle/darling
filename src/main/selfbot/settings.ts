// A standalone, opt-in registry of per-account module settings the phone can
// edit generically. It is DELIBERATELY separate from the feature registry and
// the consumer helpers, so a module declares its remote-editable settings with
// one additive call in its own setup, touching nothing shared:
//
//   sbSettings.register('afk', {
//     fields: () => [ ...SbSettingField ],
//     getValues: (accountId) => ({ key: value, ... }),   // scalars only
//     setValue: (accountId, key, value) => { persist + apply for that account }
//   })
//   // in teardown: sbSettings.unregister('afk')
//
// The Phone Link reads this (per focused module+account) and routes edits back.
// The desktop page stays the source of truth for list-shaped or advanced config.

import { EventEmitter } from 'node:events'
import type { SbSettingField, SbSettingValue, SbSettingsSnapshot } from '@shared/selfbot'

export interface SbSettingsProvider {
  /** The editable fields, in display order. Labels are French-first. */
  fields: () => SbSettingField[]
  /** Current scalar values for one account (keyed by field key). */
  getValues: (accountId: string) => Record<string, SbSettingValue>
  /** Persist + apply one field for one account. */
  setValue: (accountId: string, key: string, value: SbSettingValue) => void | Promise<void>
}

class SbSettingsRegistry extends EventEmitter {
  private providers = new Map<string, SbSettingsProvider>()

  register(id: string, provider: SbSettingsProvider): void {
    this.providers.set(id, provider)
    this.emit('change')
  }

  unregister(id: string): void {
    if (this.providers.delete(id)) this.emit('change')
  }

  has(id: string): boolean {
    return this.providers.has(id)
  }

  /** The fields + current values of one module for one account, or null. */
  snapshot(id: string, accountId: string): SbSettingsSnapshot | null {
    const p = this.providers.get(id)
    if (!p || !accountId) return null
    try {
      return { fields: p.fields(), values: p.getValues(accountId) }
    } catch {
      return null
    }
  }

  /** Set one field of one module for one account. Returns false on unknown id/key. */
  async set(id: string, accountId: string, key: string, value: SbSettingValue): Promise<boolean> {
    const p = this.providers.get(id)
    if (!p || !accountId) return false
    if (!p.fields().some((f) => f.key === key)) return false
    await p.setValue(accountId, key, value)
    this.emit('change')
    return true
  }
}

export const sbSettings = new SbSettingsRegistry()
export default sbSettings
