import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from '@shared/settings'

const dataDir = join(app.getPath('userData'), 'data')
const settingsPath = join(dataDir, 'settings.json')

function ensureDir(): void {
  try {
    mkdirSync(dataDir, { recursive: true })
  } catch {
    /* already exists */
  }
}

export function readSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath, 'utf8'))
    // Unknown / future keys are dropped; missing keys fall back to defaults.
    return SettingsSchema.parse({ ...DEFAULT_SETTINGS, ...raw })
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function writeSettings(patch: Partial<Settings>): Settings {
  const next = SettingsSchema.parse({ ...readSettings(), ...patch })
  ensureDir()
  writeFileSync(settingsPath, JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function dataDirectory(): string {
  return dataDir
}
