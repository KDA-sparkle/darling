// Which holiday decor shows, and when. Pure: shared by the renderer and tests.
// All dates are the PC's local date.

export const DECORS = ['noel', 'halloween', 'easter', 'newyear', 'valentine'] as const
export type Decor = (typeof DECORS)[number]

/**
 * The \`festive\` setting keeps the values older versions know. 'on' was "always
 * Christmas": it now means "the decor in the \`decor\` setting", for the admin.
 */
export const FESTIVE_MODES = ['auto', 'on', 'off'] as const
export type FestiveMode = (typeof FESTIVE_MODES)[number]
/** One of the choices offered in Settings. */
export type FestiveChoice = 'auto' | 'off' | Decor

/** Gregorian Easter Sunday (anonymous / Meeus algorithm). month is 0-based. */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return { month: Math.floor(n / 31) - 1, day: (n % 31) + 1 }
}

/** The holiday of a date, if any. New Year wins over Christmas on its two days. */
export function decorOfDay(d: Date = new Date()): Decor | null {
  const month = d.getMonth()
  const day = d.getDate()
  if ((month === 11 && day === 31) || (month === 0 && day === 1)) return 'newyear'
  if (month === 1 && day === 14) return 'valentine'
  if (month === 9 && day === 31) return 'halloween'
  const easter = easterSunday(d.getFullYear())
  if (month === easter.month && day === easter.day) return 'easter'
  if (month === 11 || (month === 0 && day <= 6)) return 'noel'
  return null
}

/**
 * What the setting means for this user. Only the admin may pick a decor: it is
 * stored apart ('on' + decor), so an older version still reads the settings.
 */
export function festiveChoice(mode: FestiveMode, decor: Decor, owner: boolean): FestiveChoice {
  if (mode === 'off') return 'off'
  return owner && mode === 'on' ? decor : 'auto'
}

/** The decor to draw now, or null. */
export function activeDecor(mode: FestiveMode, decor: Decor, owner: boolean, d: Date = new Date()): Decor | null {
  const choice = festiveChoice(mode, decor, owner)
  if (choice === 'off') return null
  return choice === 'auto' ? decorOfDay(d) : choice
}
