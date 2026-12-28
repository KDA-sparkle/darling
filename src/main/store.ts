import { app } from 'electron'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from '@shared/settings'
import { guardedFile, parseObject, reportProblem } from './vaultFile'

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

// Changes the file could not take: they hold until the app closes, or until a
// later save carries them.
let unsaved: Partial<Settings> = {}

export function readSettings(): Settings {
  return { ...disk.read(), ...unsaved }
}

/** False while the file is there but cannot be used (a first install is readable). */
export function settingsReadable(): boolean {
  try {
    disk.open(true)
    return true
  } catch {
    return false
  }
}

export function writeSettings(patch: Partial<Settings>): Settings {
  const changes = { ...unsaved, ...patch }
  try {
    const next = SettingsSchema.parse({ ...disk.open(true), ...changes })
    disk.write(next, true)
    unsaved = {}
    return next
  } catch {
    const next = SettingsSchema.parse({ ...disk.read(), ...changes })
    unsaved = changes
    // told at every change, so a closed alert does not hide the next loss
    reportProblem('settings', 'write', settingsPath)
    return next
  }
}

/** Saves `patch` so that `gone` cannot come back from the backup copy. False if not on disk. */
export function replaceSettings(patch: Partial<Settings>, gone: string): boolean {
  const bak = `${settingsPath}.bak`
  try {
    rmSync(bak, { force: true })
  } catch {
    return false
  }
  writeSettings(patch)
  if (Object.keys(unsaved).length) return false
  try {
    // the read before the save may have copied the previous content again
    if (readFileSync(bak, 'utf8').includes(gone)) rmSync(bak, { force: true })
  } catch {
    /* no copy */
  }
  return true
}

export function dataDirectory(): string {
  return dataDir
}
