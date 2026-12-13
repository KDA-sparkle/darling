import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  DV,
  DV_DEFAULT_INTERVAL,
  DV_KEY_RE,
  DV_MAX_ITEMS,
  DV_MAX_VALUES,
  DV_MIN_INTERVAL,
  type DvSaveResult,
  type DvState,
  type DvValue
} from '@shared/dynvalues'
import { moduleLog } from '../../logging'
import { dynValues } from '../../dynvalues/engine'

const flog = moduleLog('dynvalues')
const SOURCE = 'dynvalues'

function cleanValue(raw: unknown): DvValue | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const key = String(r.key ?? '').trim().toLowerCase()
  if (!DV_KEY_RE.test(key)) return null
  const items = (Array.isArray(r.items) ? r.items : [])
    .map((x) => String(x ?? '').trim().slice(0, 128))
    .filter(Boolean)
    .slice(0, DV_MAX_ITEMS)
  if (!items.length) return null
  return {
    key,
    items,
    intervalSec: Math.max(DV_MIN_INTERVAL, Math.round(Number(r.intervalSec) || DV_DEFAULT_INTERVAL)),
    mode: r.mode === 'random' ? 'random' : 'sequence'
  }
}

/** Small stable hash, so a random pick stays the same for a whole interval. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** The text a value shows right now (same bucket logic as the original script). */
function pick(v: DvValue, now = Date.now()): string {
  const n = v.items.length
  if (!n) return ''
  const bucket = Math.floor(now / 1000 / v.intervalSec)
  if (v.mode === 'sequence' || n === 1) return v.items[bucket % n]
  // Random, but never the same text twice in a row.
  const prev = hash(`${v.key}:${bucket - 1}`) % n
  let idx = hash(`${v.key}:${bucket}`) % n
  if (idx === prev) idx = (idx + 1) % n
  return v.items[idx]
}

export function setupDynValues(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'dynvalues')
  const file = join(dir, 'values.json')

  let values: DvValue[] = []
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw && Array.isArray(raw.values)) {
        values = raw.values.map(cleanValue).filter(Boolean).slice(0, DV_MAX_VALUES) as DvValue[]
      }
    }
  } catch (err) {
    flog.warn(`valeurs illisibles : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ values }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const register = (v: DvValue): void => {
    // The provider reads the live list, so edits apply without re-registering.
    dynValues.register(v.key, SOURCE, () => {
      const cur = values.find((x) => x.key === v.key)
      return cur ? pick(cur) : ''
    })
  }
  for (const v of values) register(v)

  const state = (): DvState => ({ values, available: dynValues.list() })
  const push = (): void => {
    getWindow()?.webContents.send(DV.event, state())
  }
  // Other modules (lyrics) adding/removing keys: refresh the list shown here.
  const onEngineChange = (): void => push()
  dynValues.on('change', onEngineChange)

  ipcMain.handle(DV.getState, (): DvState => state())

  ipcMain.handle(DV.save, (_e, raw: DvValue, previousKey?: string | null): DvSaveResult => {
    const v = cleanValue(raw)
    if (!v) {
      const key = String(raw?.key ?? '').trim()
      return { ok: false, error: DV_KEY_RE.test(key) ? 'mod.dynvalues.errItems' : 'mod.dynvalues.errKey', state: state() }
    }
    const prev = previousKey ? String(previousKey) : null
    const renaming = !!prev && prev !== v.key
    const exists = values.some((x) => x.key === v.key)
    if (dynValues.isTakenByOther(v.key, SOURCE)) {
      return { ok: false, error: 'mod.dynvalues.errReserved', state: state() }
    }
    if (exists && (!prev || renaming)) {
      return { ok: false, error: 'mod.dynvalues.errExists', state: state() }
    }
    if (!exists && !prev && values.length >= DV_MAX_VALUES) {
      return { ok: false, error: 'mod.dynvalues.errLimit', state: state() }
    }
    if (renaming) {
      values = values.filter((x) => x.key !== prev)
      dynValues.unregister(prev as string, SOURCE)
    }
    const i = values.findIndex((x) => x.key === v.key)
    if (i >= 0) values[i] = v
    else values = [...values, v]
    save()
    register(v)
    flog.info(`valeur {${v.key}} enregistrée (${v.items.length} texte(s), ${v.intervalSec}s, ${v.mode})`)
    push()
    return { ok: true, state: state() }
  })

  ipcMain.handle(DV.remove, (_e, key: string): DvState => {
    const k = String(key ?? '')
    if (values.some((x) => x.key === k)) {
      values = values.filter((x) => x.key !== k)
      save()
      dynValues.unregister(k, SOURCE)
      flog.info(`valeur {${k}} supprimée`)
    }
    push()
    return state()
  })

  flog.info(`module Valeurs dynamiques prêt (${values.length} valeur(s))`)

  return () => {
    dynValues.off('change', onEngineChange)
    for (const v of values) dynValues.unregister(v.key, SOURCE)
    ipcMain.removeHandler(DV.getState)
    ipcMain.removeHandler(DV.save)
    ipcMain.removeHandler(DV.remove)
  }
}
