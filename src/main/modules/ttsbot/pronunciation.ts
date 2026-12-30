// How a French voice should say what it would otherwise misread: Discord and game
// English, and chat abbreviations. A word that can mean something else stays out.
import { wordKey, type TtsWord } from '../../../shared/ttsbot'
import type { TtsEngineId } from '../../../shared/ttsCatalogue'

const ENGLISH: Record<string, string> = {
  bot: 'botte', bots: 'bottes',
  stream: 'strime', streams: 'strimes', streamer: 'strimeur', streamers: 'strimeurs',
  boost: 'bouste', boosts: 'boustes', lag: 'lague', lags: 'lagues', skin: 'skine', skins: 'skines',
  game: 'guème', games: 'guèmes', team: 'tim', teams: 'tims', noob: 'noube', noobs: 'noubes',
  loot: 'loute', loots: 'loutes', spawn: 'spaune', build: 'bilde', builds: 'bildes', level: 'lèvèle',
  cheat: 'tchite', cheater: 'tchiteur', cheaters: 'tchiteurs'
}

/** Chat abbreviations: no voice expands them by itself. */
const SHORT: Record<string, string> = {
  afk: 'a èf ka', dm: 'dé ème', dms: 'dé ème', mp: 'message privé',
  gg: 'gé gé', ez: 'izi', omg: 'o ème gé', wtf: 'doublevé té èf', irl: 'dans la vraie vie',
  mdr: 'mort de rire', ptdr: 'pété de rire', jsp: 'je sais pas', tkt: 't’inquiète', stp: 's’il te plaît',
  svp: 's’il vous plaît', bjr: 'bonjour', slt: 'salut', pk: 'pourquoi', pcq: 'parce que',
  bcp: 'beaucoup', mtn: 'maintenant', tjr: 'toujours', tjrs: 'toujours', vrmt: 'vraiment', dsl: 'désolé',
  mrc: 'merci', msg: 'message', rdv: 'rendez-vous', qqn: 'quelqu’un', qqch: 'quelque chose',
  ajd: 'aujourd’hui', auj: 'aujourd’hui', jtm: 'je t’aime', jpp: 'j’en peux plus', tmtc: 'toi même tu sais', tfq: 'tu fais quoi'
}

export const BUILT_IN: Record<string, string> = { ...ENGLISH, ...SHORT }

/**
 * Each engine has its own English rewrites. Pocket already says most English words:
 * only those a transcription heard better rewritten, in two series of the real
 * engine, are kept for it. Supertonic needs them all ("bot" is heard "beau"
 * without), except "team", understood better as written.
 */
const POCKET_ENGLISH = ['loot', 'loots', 'build', 'builds', 'cheat', 'cheater', 'cheaters']
const POCKET = { ...Object.fromEntries(POCKET_ENGLISH.map((w) => [w, ENGLISH[w]])), ...SHORT }
const TABLES: Record<'default' | TtsEngineId, Record<string, string>> = {
  default: BUILT_IN,
  'pocket-french': POCKET,
  'pocket-french-hd': POCKET,
  'supertonic-3': Object.fromEntries(Object.entries(BUILT_IN).filter(([w]) => w !== 'team' && w !== 'teams'))
}

/** Left exactly as typed: code blocks, links, Discord tokens (mentions, emojis) and @handles. */
const KEPT = /(```[\s\S]*?(?:```|$)|<?\b(?:https?:\/\/|www\.)[^\s>)\]]+>?|\b[\w-]+(?:\.[\w-]+)+\/\S*|<[^<>\n]*>|@[^\s@]+)/gi
/** A whole word: `x_bot` or `ro-bot` are one word, not "bot". */
const WORD = /[\p{L}\p{M}\p{N}]+(?:[_-]+[\p{L}\p{M}\p{N}]+)*/gu

/** The text as a voice of `lang` should be given it. The server's own words come first. */
export function pronounce(raw: string, lang: string, own: readonly TtsWord[] = [], engine: TtsEngineId | 'default' = 'default'): string {
  if (!lang.toLowerCase().startsWith('fr')) return raw
  const table = new Map(Object.entries(TABLES[engine]))
  for (const w of own) table.set(wordKey(w.word), w.say)
  const say = (word: string): string => {
    const whole = table.get(wordKey(word))
    if (whole !== undefined) return whole
    // « ce bot-là », « bot-ci » : the word before still reads as itself.
    const [, stem, tail] = /^(.+)(-(?:l[àa]|ci))$/iu.exec(word.normalize('NFC')) ?? []
    const said = stem && table.get(wordKey(stem))
    return said ? said + tail : word
  }
  return raw
    .split(KEPT)
    .map((part, i) => (i % 2 ? part : part.replace(WORD, say)))
    .join('')
}
