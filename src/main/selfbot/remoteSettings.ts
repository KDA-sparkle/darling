// Thin helper over the sbSettings registry: a module only declares its fields,
// how to read its config and how to apply one change. The registry has
// already checked the value against the field (type, bounds, options) before
// apply runs.

import type { SbSettingField, SbSettingValue } from '@shared/selfbot'
import { sbSettings } from './settings'

export interface RemoteSettingsSpec {
  fields: SbSettingField[]
  /** The account's config; only the declared keys with scalar values are sent. */
  read: (accountId: string) => object
  /** Persist + apply one checked value for one account. */
  apply: (accountId: string, key: string, value: SbSettingValue) => void | Promise<void>
}

/** Register a module's phone-editable settings. Returns the unregister call. */
export function registerRemoteSettings(id: string, spec: RemoteSettingsSpec): () => void {
  sbSettings.register(id, {
    fields: () => spec.fields,
    getValues: (accountId) => {
      const src = spec.read(accountId) as Record<string, unknown>
      const out: Record<string, SbSettingValue> = {}
      for (const f of spec.fields) {
        const v = src[f.key]
        if (f.kind === 'list') {
          // Only the string items; anything else in the array is dropped.
          if (Array.isArray(v)) out[f.key] = v.filter((x): x is string => typeof x === 'string')
        } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          // Select options are strings; a numeric config value is sent as one.
          out[f.key] = f.kind === 'select' ? String(v) : v
        }
      }
      return out
    },
    setValue: (accountId, key, value) => spec.apply(accountId, key, value)
  })
  return () => sbSettings.unregister(id)
}
