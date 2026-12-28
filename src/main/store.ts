import { app } from 'electron'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from '@shared/settings'
import { guardedFile, parseObject } from './vaultFile'

const dataDir = join(app.getPath('userData'), 'data')
const settingsPath = join(dataDir, 'settings.json')

// Protected like the vaults: atomic writes, a .bak, a damaged file is kept aside
// and told, never silently replaced by the defaults.
const disk = guardedFile<Settings>(settingsPath, {
  name: 'settings',
  // Unknown / future keys are dropped; missing keys fall back to defaults.
  parse: (text) => {
    const raw = parseObject<Record<string, unknown>>(text)
    const parsed = raw && SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...raw })
    return parsed?.success ? parsed.data : null
  },
  empty: () => ({ ...DEFAULT_SETTINGS })
})

export function readSettings(): Settings {
  return { ...disk.read() }
}

export function writeSettings(patch: Partial<Settings>): Settings {
  let current: Settings
  try {
    current = disk.open()
  } catch {
    // damaged without a backup: the change lasts this session, the file stays
    return SettingsSchema.parse({ ...disk.read(), ...patch })
  }
  const next = SettingsSchema.parse({ ...current, ...patch })
  try {
    disk.write(next)
  } catch {
    /* reported by the guard; the previous file is intact */
  }
  return next
}

export function dataDirectory(): string {
  return dataDir
}
