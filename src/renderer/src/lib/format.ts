export type ClassValue = string | false | null | undefined

export function cx(...parts: ClassValue[]): string {
  return parts.filter(Boolean).join(' ')
}

/** Lowercase and strip diacritics so a search matches whether or not the
 *  user typed the accents (e.g. "modele" finds "Modèle", "echo" finds "Écho"). */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Case- and accent-insensitive alphabetical compare for localized labels. */
export function byLabel(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' })
}
