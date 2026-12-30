// Turns a raw Discord message into something worth saying out loud.
import { TTS_MAX_CHARS } from '../../../shared/ttsbot'

export interface SpokenNames {
  user: (id: string) => string | undefined
  channel: (id: string) => string | undefined
  role: (id: string) => string | undefined
}

const WORDS = {
  fr: { link: 'lien', code: 'bloc de code', spoiler: 'spoiler', user: 'quelqu’un', channel: 'un salon', role: 'un rôle', date: 'une date' },
  en: { link: 'link', code: 'code block', spoiler: 'spoiler', user: 'someone', channel: 'a channel', role: 'a role', date: 'a date' }
}
const SAYS: Record<string, string> = { fr: 'dit', en: 'says', es: 'dice', de: 'sagt', it: 'dice', pt: 'diz', nl: 'zegt' }

/** The language of the few words added around a message. */
const spokenLang = (lang: string): 'fr' | 'en' => (lang.toLowerCase().startsWith('fr') ? 'fr' : 'en')

/** Names are read without decoration: symbols and emojis in a pseudo only add noise. */
export function spokenName(name: string): string {
  const clean = name
    .replace(/[_.|•·~*`]+/g, ' ')
    .replace(/[^\p{L}\p{N} '’-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (clean || name).slice(0, 32)
}

export function spokenText(raw: string, names: SpokenNames, lang: string): string {
  const w = WORDS[spokenLang(lang)]
  const out = raw
    .slice(0, 4000)
    .replace(/```[\s\S]*?(```|$)/g, ` ${w.code} `)
    .replace(/\|\|[\s\S]+?\|\|/g, ` ${w.spoiler} `)
    .replace(/`([^`\n]*)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\(<?https?:\/\/[^\s)]+>?\)/g, '$1')
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s>]+>?/gi, ` ${w.link} `)
    .replace(/<a?:(\w+):\d+>/g, (_m, n: string) => ` ${n.replace(/_+/g, ' ')} `)
    .replace(/<@&(\d+)>/g, (_m, id: string) => ` ${names.role(id) ?? w.role} `)
    .replace(/<@!?(\d+)>/g, (_m, id: string) => {
      const n = names.user(id)
      return ` ${n ? spokenName(n) : w.user} `
    })
    .replace(/<#(\d+)>/g, (_m, id: string) => ` ${names.channel(id) ?? w.channel} `)
    .replace(/<t:-?\d+(?::\w)?>/g, ` ${w.date} `)
    .replace(/<\/([\w -]+):\d+>/g, '$1')
    .replace(/^\s*(?:>{1,3}|#{1,3}|-#|[-*])\s+/gm, '')
    .replace(/(\*\*|__|~~|\*)/g, '')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1$2')
    .replace(/(.)\1{5,}/gu, '$1$1$1')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return out.length > TTS_MAX_CHARS ? out.slice(0, TTS_MAX_CHARS).replace(/\s+\S*$/, '') : out
}

/** A name as said in an announcement: never an id, a link or a mention. */
function sayable(name: string, nobody: string): string {
  const clean = spokenName(name.replace(/(https?:\/\/|www\.|discord\.gg)\S*|\S+\.\S+\/\S*|<[^>]*>|\d{15,}/gi, ' '))
  return /[\p{L}\p{N}]/u.test(clean) ? clean.trim() : nobody
}

/** « Alice, Bob et 3 autres ont rejoint le salon. » */
export function announcement(joined: string[], left: string[], lang: string): string {
  const fr = spokenLang(lang) === 'fr'
  const list = (names: string[]): string => {
    const all = names.map((n) => sayable(n, WORDS[fr ? 'fr' : 'en'].user))
    const shown = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} ${fr ? 'autres' : 'others'}`] : all
    const last = shown.pop() as string
    const out = shown.length ? `${shown.join(', ')} ${fr ? 'et' : 'and'} ${last}` : last
    return out[0].toUpperCase() + out.slice(1)
  }
  const line = (names: string[], one: string, many: string): string => (names.length ? `${list(names)} ${names.length > 1 ? many : one} le salon.` : '')
  return [
    fr ? line(joined, 'a rejoint', 'ont rejoint') : joined.length ? `${list(joined)} joined the channel.` : '',
    fr ? line(left, 'a quitté', 'ont quitté') : left.length ? `${list(left)} left the channel.` : ''
  ].filter(Boolean).join(' ')
}

export function withName(name: string, text: string, lang: string): string {
  const says = SAYS[lang.slice(0, 2).toLowerCase()]
  return `${spokenName(name)}${says ? ` ${says}` : ''} : ${text}`
}
