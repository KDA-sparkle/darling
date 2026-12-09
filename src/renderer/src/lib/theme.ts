// Helpers for the Theme Workshop: apply a set of custom CSS-variable overrides
// on <html> (they win over the stylesheet's [data-theme]/[data-accent] rules),
// and convert between hex and the "r g b" triplet format the tokens use.
import type { ThVars } from '@shared/themes'

// Editor key → CSS custom property.
export const VAR_MAP: Record<keyof ThVars, string> = {
  bg: '--bg',
  surface: '--surface',
  raised: '--raised',
  ink: '--ink',
  muted: '--muted',
  faint: '--faint',
  accent: '--accent',
  accent2: '--accent-2',
  ok: '--ok',
  warn: '--warn',
  danger: '--danger'
}

const KEYS = Object.keys(VAR_MAP) as (keyof ThVars)[]

/** Apply the override triplets, or clear every override when given null. */
export function applyThemeVars(vars: ThVars | null): void {
  const el = document.documentElement
  for (const k of KEYS) {
    if (vars) el.style.setProperty(VAR_MAP[k], vars[k])
    else el.style.removeProperty(VAR_MAP[k])
  }
}

/** Read the currently-effective triplets from the live stylesheet/overrides. */
export function readCurrentVars(): ThVars {
  const cs = getComputedStyle(document.documentElement)
  const out = {} as ThVars
  for (const k of KEYS) out[k] = cs.getPropertyValue(VAR_MAP[k]).trim() || '255 255 255'
  return out
}

/** "12 13 18" → "#0c0d12" */
export function tripletToHex(triplet: string): string {
  const parts = triplet.trim().split(/\s+/).map((n) => Math.max(0, Math.min(255, parseInt(n, 10) || 0)))
  const [r, g, b] = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
  return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')
}

/** "#0c0d12" → "12 13 18" */
export function hexToTriplet(hex: string): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) || 0
  const g = parseInt(h.slice(2, 4), 16) || 0
  const b = parseInt(h.slice(4, 6), 16) || 0
  return `${r} ${g} ${b}`
}
