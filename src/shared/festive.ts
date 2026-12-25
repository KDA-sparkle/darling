// When the seasonal festive overlay should be shown. Shared so the renderer and
// any future surface agree on the same window.

export type FestiveMode = 'auto' | 'on' | 'off'

/**
 * The Christmas window: all of December through January 6th (Epiphany). Based on
 * the local date, which is what the user asked for ("se base sur la date du PC").
 */
export function isFestiveSeason(d: Date = new Date()): boolean {
  const month = d.getMonth() // 0 = January ... 11 = December
  const day = d.getDate()
  if (month === 11) return true // December
  if (month === 0 && day <= 6) return true // January 1-6
  return false
}

/** Resolve the effective on/off state from the user's setting and the date. */
export function festiveActive(mode: FestiveMode, d: Date = new Date()): boolean {
  if (mode === 'off') return false
  if (mode === 'on') return true
  return isFestiveSeason(d)
}
