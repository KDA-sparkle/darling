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

  /**
   * Set one field of one module for one account. Returns false on an unknown
   * id/key or a value that does not fit the field (wrong type, or a select
   * value outside its options). The phone is authenticated, but a bad value
   * must never reach a module's config or driver, so we validate and coerce
   * here, in the one place every edit flows through: numbers are clamped to
   * [min, max] and snapped to step, text is capped at max, toggles must be
   * boolean, selects must name a declared option.
   */
  async set(id: string, accountId: string, key: string, value: SbSettingValue): Promise<boolean> {
    const p = this.providers.get(id)
    if (!p || !accountId) return false
    const field = p.fields().find((f) => f.key === key)
    if (!field) return false
    const coerced = coerceValue(field, value)
    if (coerced === undefined) return false
    await p.setValue(accountId, key, coerced)
    this.emit('change')
    return true
  }

  /**
   * Add or remove ONE item of a 'list' field. Reads the module's CURRENT list
   * (not a copy from the phone) and writes it back through set(), so a list the
   * desktop page changed meanwhile is not clobbered. Returns false on an unknown
   * id/key, a non-list field, or an empty item.
   */
  async setListItem(id: string, accountId: string, key: string, op: 'add' | 'remove', item: string): Promise<boolean> {
    const p = this.providers.get(id)
    if (!p || !accountId) return false
    const field = p.fields().find((f) => f.key === key)
    if (!field || field.kind !== 'list') return false
    const raw = typeof item === 'string' ? item.trim() : ''
    if (!raw) return false
    const itemMax = typeof field.itemMax === 'number' ? field.itemMax : 200
    const maxItems = typeof field.maxItems === 'number' ? field.maxItems : 200
    let cur: SbSettingValue | undefined
    try {
      cur = p.getValues(accountId)[key]
    } catch {
      return false
    }
    const arr = Array.isArray(cur) ? cur.filter((x): x is string => typeof x === 'string') : []
    // Apply the single op WITHOUT going through the whole-list coercion: that
    // caps to maxItems and would silently drop items if the live list is longer
    // than this field's declared cap (store caps can be higher). A per-item edit
    // must never shrink the existing list.
    let next: string[]
    if (op === 'add') {
      const v = raw.slice(0, itemMax)
      if (arr.includes(v)) return true // already present: no-op
      if (arr.length >= maxItems) return false // list full: refuse, keep the list intact
      next = [...arr, v]
    } else {
      next = arr.filter((x) => x !== raw)
      if (next.length === arr.length) return true // nothing to remove: no-op
    }
    await p.setValue(accountId, key, next)
    this.emit('change')
    return true
  }
}

/** Validate + coerce a raw value against its field. undefined = refuse. */
function coerceValue(field: SbSettingField, value: SbSettingValue): SbSettingValue | undefined {
  switch (field.kind) {
    case 'toggle':
      return typeof value === 'boolean' ? value : undefined
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value)
      if (!Number.isFinite(n)) return undefined
      const step = field.step > 0 ? field.step : 1
      const clamped = Math.min(field.max, Math.max(field.min, n))
      const snapped = field.min + Math.round((clamped - field.min) / step) * step
      return Math.min(field.max, Math.max(field.min, snapped))
    }
    case 'text': {
      if (typeof value !== 'string') return undefined
      return typeof field.max === 'number' ? value.slice(0, field.max) : value
    }
    case 'select':
      return field.options.some((o) => o.value === value) ? value : undefined
    case 'list': {
      if (!Array.isArray(value)) return undefined
      const itemMax = typeof field.itemMax === 'number' ? field.itemMax : 200
      const maxItems = typeof field.maxItems === 'number' ? field.maxItems : 200
      const out: string[] = []
      for (const raw of value) {
        if (typeof raw !== 'string') continue
        const s = raw.trim().slice(0, itemMax)
        if (s && !out.includes(s)) out.push(s)
        if (out.length >= maxItems) break
      }
      return out
    }
    default:
      return undefined
  }
}

export const sbSettings = new SbSettingsRegistry()
export default sbSettings
