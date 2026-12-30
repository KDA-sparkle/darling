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

const SMALL_CAPS: Record<string, string> = Object.fromEntries(
  [...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ'].map((c, i) => [c, 'abcdefghijklmnopqrstuvwyz'[i]])
)

/** Decorated letters (𝓢, Ｓ, ꜱ, 🅢) as the plain ones a voice can read; stacked accents dropped. */
export const plain = (text: string): string =>
  text
    .replace(/[\u{1F150}-\u{1F169}\u{1F170}-\u{1F189}]/gu, (c) => String.fromCharCode(65 + ((c.codePointAt(0)! - 0x1f150) % 32)))
    .normalize('NFKC')
    .replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ]/g, (c) => SMALL_CAPS[c])
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')

/** Something a voice can say: a letter, a digit or at least an emoji. */
const something = /[\p{L}\p{N}\p{Extended_Pictographic}]/u

/** Names are read without decoration; one the voice cannot read becomes « Quelqu’un ». */
export function spokenName(name: string, lang = 'fr'): string {
  let clean = plain(name)
  // These voices read Latin letters only: others would come out as mumbling.
  if (/^(fr|en|es|de|it|pt|nl)/i.test(lang)) clean = clean.replace(/(?!\p{Script=Latin})\p{L}/gu, ' ')
  clean = clean
    .replace(/[_.|•·~*`]+/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N} '’-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/[\p{L}\p{N}]/u.test(clean)) return clean.slice(0, 32)
  const nobody = WORDS[spokenLang(lang)].user
  return nobody[0].toUpperCase() + nobody.slice(1)
}

/** What a voice of this computer is given: no emoji or symbol, which it turns into noise. */
export const unsymbolled = (text: string): string =>
  text
    .replace(/(?!°)[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export function spokenText(raw: string, names: SpokenNames, lang: string): string {
  const w = WORDS[spokenLang(lang)]
  const out = plain(raw.slice(0, 4000))
    .replace(/```[\s\S]*?(```|$)/g, ` ${w.code} `)
    .replace(/\|\|[\s\S]+?\|\|/g, ` ${w.spoiler} `)
    .replace(/`([^`\n]*)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\(<?https?:\/\/[^\s)]+>?\)/g, '$1')
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s>]+>?/gi, ` ${w.link} `)
    .replace(/<a?:(\w+):\d+>/g, (_m, n: string) => ` ${n.replace(/_+/g, ' ')} `)
    .replace(/<@&(\d+)>/g, (_m, id: string) => ` ${names.role(id) ?? w.role} `)
    .replace(/<@!?(\d+)>/g, (_m, id: string) => {
      const n = names.user(id)
      return ` ${n ? spokenName(n, lang) : w.user} `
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
  if (!something.test(out)) return ''
  return out.length > TTS_MAX_CHARS ? out.slice(0, TTS_MAX_CHARS).replace(/\s+\S*$/, '') : out
}

/** A name as said in an announcement: never an id, a link or a mention. */
function sayable(name: string, lang: string): string {
  return spokenName(name.replace(/(https?:\/\/|www\.|discord\.gg)\S*|\S+\.\S+\/\S*|<[^>]*>|\d{15,}/gi, ' '), lang)
}

/** « Alice, Bob et 3 autres ont rejoint le salon. » */
export function announcement(joined: string[], left: string[], lang: string): string {
  const fr = spokenLang(lang) === 'fr'
  const list = (names: string[]): string => {
    const all = names.map((n, i) => {
      const said = sayable(n, lang)
      // Capital only at the start of the sentence.
      return i && said === (fr ? 'Quelqu’un' : 'Someone') ? said.toLowerCase() : said
    })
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
  return `${spokenName(name, lang)}${says ? ` ${says}` : ''} : ${text}`
}
