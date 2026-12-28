// The languages the free online voice reads, and how to name and compare them.

/** One code per voice. The first code of a language is its default voice. */
export const ONLINE_CODES = [
  'fr-FR', 'fr-CA', 'en-US', 'en-GB', 'en-AU', 'en-IN', 'es-ES', 'es-US', 'pt-BR', 'pt-PT', 'de', 'it', 'nl',
  'af', 'am', 'ar', 'bg', 'bn', 'bs', 'ca', 'cs', 'cy', 'da', 'el', 'et', 'eu', 'fi', 'gl', 'gu', 'ha', 'hi', 'hr',
  'hu', 'id', 'is', 'iw', 'ja', 'jw', 'km', 'kn', 'ko', 'la', 'lt', 'lv', 'ml', 'mr', 'ms', 'my', 'ne', 'no', 'pa',
  'pl', 'ro', 'ru', 'si', 'sk', 'sq', 'sr', 'su', 'sv', 'sw', 'ta', 'te', 'th', 'tl', 'tr', 'uk', 'ur', 'vi',
  'yue', 'zh-CN', 'zh-TW'
]

/** The language of a code: 'fr-CA' → 'fr'. The Chinese codes stay apart. */
export function languageOf(code: string): string {
  if (/^zh[-_](tw|cn)$/i.test(code)) return `zh-${code.slice(3).toUpperCase()}`
  const base = code.split(/[-_]/)[0].toLowerCase()
  return base === 'nb' ? 'no' : base
}

export const defaultCode = (lang: string): string => ONLINE_CODES.find((c) => languageOf(c) === lang) ?? lang

/** 'iw' and 'jw' are the voice service's old codes for Hebrew and Javanese. */
const OFFICIAL: Record<string, string> = { iw: 'he', jw: 'jv' }
const names = new Map<string, Intl.DisplayNames>()

export function languageName(code: string, locale: string): string {
  const ui = locale.startsWith('fr') ? 'fr' : 'en'
  let dn = names.get(ui)
  if (!dn) names.set(ui, (dn = new Intl.DisplayNames([ui], { type: 'language' })))
  let name = code
  try {
    name = dn.of(OFFICIAL[code] ?? code) ?? code
  } catch {
    /* an unknown code keeps its own name */
  }
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** For searching: lowercase, without accents. */
export const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
