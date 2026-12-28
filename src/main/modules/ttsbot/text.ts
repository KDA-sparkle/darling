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

export function withName(name: string, text: string, lang: string): string {
  const says = SAYS[lang.slice(0, 2).toLowerCase()]
  return `${spokenName(name)}${says ? ` ${says}` : ''} : ${text}`
}
