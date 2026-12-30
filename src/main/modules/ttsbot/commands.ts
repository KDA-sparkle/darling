// The slash commands of the TTS bot. Other tools or other code may own commands on
// the same bot, so this module only ever touches its own, one at a time: never the
// bulk overwrite (PUT), which would erase everything else.
import { TTS_MAX_CHARS } from '../../../shared/ttsbot'

export interface CommandDef {
  name: string
  description: string
  description_localizations: Record<string, string>
  name_localizations?: Record<string, string>
  options?: Record<string, unknown>[]
}

const loc = (fr: string): Record<string, string> => ({ fr })

const help = (name: string, fr: string): CommandDef => ({
  name,
  name_localizations: loc(fr),
  description: 'How to use the reading bot',
  description_localizations: loc('Comment utiliser le bot de lecture')
})
/** The help command: the second name is used when another tool already has the first. */
export const helpDefs: CommandDef[] = [help('help', 'aide'), help('tts-help', 'tts-aide')]

export function commandDefs(withSay: boolean): CommandDef[] {
  const say: CommandDef = {
    name: 'tts',
    description: 'Read a text aloud in your voice channel',
    description_localizations: loc('Lire un texte à voix haute dans ton salon vocal'),
    options: [
      {
        type: 3,
        name: 'text',
        name_localizations: loc('texte'),
        description: 'What to read',
        description_localizations: loc('Ce qu’il faut lire'),
        required: true,
        max_length: TTS_MAX_CHARS
      }
    ]
  }
  const option = (name: string, fr: string, description: string, descriptionFr: string): Record<string, unknown> => ({
    type: 3,
    name,
    name_localizations: loc(fr),
    description,
    description_localizations: loc(descriptionFr),
    required: false,
    autocomplete: true
  })
  const rest: CommandDef[] = [
    {
      name: 'join',
      description: 'Bring the reading bot to your voice channel',
      description_localizations: loc('Faire venir le bot de lecture dans ton salon vocal')
    },
    {
      name: 'leave',
      description: 'Empty the reading queue and leave the voice channel',
      description_localizations: loc('Vider la file de lecture et quitter le salon vocal')
    },
    {
      name: 'tts-voice',
      name_localizations: loc('tts-voix'),
      description: 'Choose the language that reads you (most have a single online voice)',
      description_localizations: loc('Choisir la langue qui te lit (souvent une seule voix en ligne)'),
      options: [
        option('language', 'langue', 'Type to search a language', 'Écris pour chercher une langue'),
        option('voice', 'voix', 'A voice of that language', 'Une voix de cette langue')
      ]
    },
    {
      name: 'tts-skip',
      name_localizations: loc('tts-passer'),
      description: 'Skip the message being read',
      description_localizations: loc('Passer le message en cours de lecture')
    },
    {
      name: 'tts-stop',
      description: 'Stop reading and empty the queue',
      description_localizations: loc('Arrêter la lecture et vider la file')
    },
    helpDefs[0]
  ]
  return withSay ? [say, ...rest] : rest
}

export type Reply =
  | 'queued' | 'busy' | 'full' | 'empty' | 'off' | 'not-in-voice' | 'not-with-bot'
  | 'no-view' | 'no-connect' | 'no-speak' | 'unsupported' | 'channel-full' | 'afk' | 'failed'
  | 'joined' | 'already' | 'elsewhere' | 'left' | 'not-connected'
  | 'skipped' | 'nothing' | 'stopped' | 'voice-set' | 'language-set' | 'voice-reset' | 'voice-unknown' | 'voice-none' | 'voice-only' | 'member-full' | 'voice-locked'

/** French then English; {x} is a channel, a voice, a language or what to do next; {help} points to the help and {join} names /join when it is ours. */
const REPLIES: Record<Reply, [string, string]> = {
  queued: ['Ajouté à la file de lecture.', 'Added to the reading queue.'],
  busy: ['Le bot lit déjà dans un autre salon vocal : rejoins-le, ou attends qu’il soit libre. {help}', 'The bot is already reading in another voice channel: join it, or wait until it is free. {help}'],
  full: ['La file de lecture est pleine, réessaie dans un instant.', 'The queue is full, try again in a moment.'],
  empty: ['Il n’y a rien à lire dans ce texte.', 'There is nothing to read in that text.'],
  off: ['Cette commande est désactivée ici. {help}', 'This command is turned off here. {help}'],
  'not-in-voice': ['Rejoins d’abord un salon vocal, puis réessaie. {help}', 'Join a voice channel first, then try again. {help}'],
  'not-with-bot': ['Il faut être dans le même salon vocal que le bot : rejoins-le, puis réessaie. {help}', 'You need to be in the same voice channel as the bot: join it, then try again. {help}'],
  'no-view': ['Le bot ne voit pas ton salon vocal : change de salon, ou demande à un modérateur de lui donner accès.', 'The bot cannot see your voice channel: switch channels, or ask a moderator to give it access.'],
  'no-connect': ['Le bot n’a pas le droit de se connecter à ton salon vocal : demande à un modérateur de l’autoriser.', 'The bot is not allowed to connect to your voice channel: ask a moderator to allow it.'],
  'no-speak': ['Le bot n’a pas le droit de parler dans ton salon vocal : demande à un modérateur de l’autoriser.', 'The bot is not allowed to speak in your voice channel: ask a moderator to allow it.'],
  unsupported: ['Les salons de conférence ne sont pas pris en charge : va dans un salon vocal classique.', 'Stage channels are not supported: use a regular voice channel.'],
  'channel-full': ['Ton salon vocal est plein : libère une place ou change de salon.', 'Your voice channel is full: free a spot or switch channels.'],
  afk: ['Le bot ne lit pas dans le salon AFK : va dans un autre salon vocal.', 'The bot does not read in the AFK channel: use another voice channel.'],
  failed: ['Impossible de lire pour le moment, réessaie dans un instant. {help}', 'Cannot read right now, try again in a moment. {help}'],
  joined: ['J’arrive. Ma voix est générée par ordinateur. {x}', 'On my way. My voice is computer-generated. {x}'],
  already: ['Je suis déjà dans ton salon vocal. {help}', 'I am already in your voice channel. {help}'],
  elsewhere: ['Je suis déjà dans {x} avec du monde : rejoins-nous, ou attends que je sois libre. {help}', 'I am already in {x} with people: join us, or wait until I am free. {help}'],
  left: ['Je quitte le salon vocal.', 'Leaving the voice channel.'],
  'not-connected': ['Je ne suis dans aucun salon vocal{join}. {help}', 'I am not in a voice channel{join}. {help}'],
  skipped: ['Message passé.', 'Skipped.'],
  nothing: ['Rien n’est en cours de lecture.', 'Nothing is being read.'],
  stopped: ['Lecture arrêtée et file vidée.', 'Stopped, and the queue is empty.'],
  'voice-set': ['Voix enregistrée : {x}.', 'Voice saved: {x}.'],
  'language-set': ['Langue enregistrée : {x}. Elle a plusieurs voix, à choisir avec l’option « voix ».', 'Language saved: {x}. It has several voices, pick one with the “voice” option.'],
  'voice-only': ['Langue enregistrée : {x}. Une seule voix existe pour elle, elle est choisie.', 'Language saved: {x}. It has a single voice, now selected.'],
  'member-full': ['Tu as déjà 5 messages en attente, laisse le bot les lire.', 'You already have 5 messages waiting, let the bot read them.'],
  'voice-reset': ['Tu utilises de nouveau la voix par défaut du serveur.', 'You are back to the server default voice.'],
  'voice-unknown': ['Choix inconnu, prends-en un dans la liste.', 'Unknown choice, pick one from the list.'],
  'voice-none': ['Choisis une langue, une voix, ou la voix par défaut.', 'Pick a language, a voice, or the default voice.'],
  'voice-locked': ['Cette voix est verrouillée, prends-en une dans la liste.', 'This voice is locked, pick one from the list.']
}

const pointer = (help: string, fr: boolean): string => (help ? `${fr ? 'Aide : ' : 'Help: '}/${help}` : '')

/** `help` is the name of the help command as the reader sees it, when this server has it. */
export const replyText = (r: Reply, locale: string, x = '', help = '', join = false): string => {
  const fr = locale.startsWith('fr')
  return REPLIES[r][fr ? 0 : 1]
    .replace('{x}', () => x)
    .replace('{join}', join ? (fr ? ' : fais-moi venir avec /join' : ': bring me in with /join') : '')
    .replace('{help}', pointer(help, fr))
    .trim()
}

/** What a server really offers, as its settings stand. */
export interface Usage {
  /** Names under which this module's commands exist here. */
  commands: ReadonlySet<string>
  /** The text channel that is read, when one is. */
  channelId?: string
  voiceChat: boolean
  /** Writing is enough to bring the bot. */
  joinsAuthor: boolean
  /** It joins some chosen members on its own. */
  follows: boolean
  announces?: boolean
}

/** The help command's name as the reader sees it, or nothing when this server has none. */
export const helpName = (commands: ReadonlySet<string>, locale: string): string => {
  const def = helpDefs.find((d) => commands.has(d.name))
  if (!def) return ''
  return (locale.startsWith('fr') && def.name_localizations?.['fr']) || def.name
}

const places = (u: Usage, fr: boolean): string =>
  [u.channelId ? `<#${u.channelId}>` : '', u.voiceChat ? (fr ? 'le chat du vocal' : 'the voice channel chat') : '']
    .filter(Boolean)
    .join(fr ? ' ou ' : ' or ')

/** One sentence after /join: what to do now. */
export const nextStep = (u: Usage, locale: string): string => {
  const fr = locale.startsWith('fr')
  const where = places(u, fr)
  if (where) return fr ? `Écris dans ${where} et je lis.` : `Write in ${where} and I will read it.`
  if (u.commands.has('tts')) return fr ? 'Utilise /tts pour me faire lire un texte.' : 'Use /tts to have me read a text.'
  return pointer(helpName(u.commands, locale), fr)
}

/** The whole /help answer, in French or English. */
export function helpText(u: Usage, locale: string): string {
  const fr = locale.startsWith('fr')
  const t = (french: string, english: string): string => (fr ? french : english)
  const where = places(u, fr)
  const say = u.commands.has('tts')
  const join = u.commands.has('join')
  const write = where
    ? t(`Écris dans ${where}`, `Write in ${where}`) + (say ? t(' (ou utilise /tts)', ' (or use /tts)') : '') + t(' : je lis à voix haute.', ': I read it aloud.')
    : say
      ? t('Utilise /tts : je lis ton texte à voix haute.', 'Use /tts: I read your text aloud.')
      : t('Pour l’instant, aucun message n’est lu sur ce serveur.', 'No message is read on this server for now.')
  const steps = [t('Rejoins un salon vocal.', 'Join a voice channel.'), join ? t('Tape /join pour me faire venir.', 'Type /join to bring me in.') : '', write].filter(Boolean)
  const line = (name: string, shown: string, french: string, english: string): string =>
    u.commands.has(name) ? `• ${shown}${t(' : ', ': ')}${t(french, english)}` : ''
  const commands = [
    line('join', '/join', 'je viens dans ton vocal.', 'I come to your voice channel.'),
    line('leave', '/leave', 'je pars.', 'I leave.'),
    line('tts', t('/tts texte:Salut tout le monde', '/tts text:Hi everyone'), 'je lis ce texte, sans l’écrire dans un salon.', 'I read that text, without posting it in a channel.'),
    line('tts-voice', t('/tts-voix langue:Anglais', '/tts-voice language:English'), 'choisis la langue et la voix qui te lisent.', 'choose the language and voice that read you.'),
    line('tts-skip', t('/tts-passer', '/tts-skip'), 'passe le message en cours.', 'skips the current message.'),
    line('tts-stop', '/tts-stop', 'arrête la lecture et vide la file.', 'stops reading and empties the queue.')
  ].filter(Boolean)
  const notes = [
    where ? t('Je ne lis que les personnes présentes dans mon salon vocal.', 'I only read people who are in my voice channel.') : '',
    where && u.joinsAuthor
      ? (join
          ? t('Pas besoin de /join : écrire depuis un vocal me fait venir.', 'No need for /join: writing while in voice brings me in.')
          : t('Écrire depuis un vocal me fait venir.', 'Writing while in voice brings me in.')) +
        (u.commands.has('leave')
          ? t(' Après un /leave, ça ne suffit plus', ' After a /leave, that is no longer enough') + (join ? t(' : refais /join.', ': use /join again.') : '.')
          : '')
      : '',
    u.follows ? t('Je rejoins aussi tout seul certains membres choisis.', 'I also join some chosen members on my own.') : '',
    u.announces ? t('J’annonce qui rejoint ou quitte mon salon vocal.', 'I announce who joins or leaves my voice channel.') : '',
    t('Je pars seul quand il n’y a plus personne.', 'I leave on my own once nobody is left.'),
    t('Ma voix est générée par ordinateur.', 'My voice is computer-generated.')
  ].filter(Boolean)
  return [
    t('**Je lis des messages à voix haute dans ton salon vocal.**', '**I read messages aloud in your voice channel.**'),
    '',
    t('**Pour commencer**', '**Getting started**'),
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    ...notes,
    '',
    t('**Commandes**', '**Commands**'),
    ...commands,
    '',
    t('**Ça ne marche pas ?**', '**Not working?**'),
    t('• Tu n’es pas en vocal : rejoins-en un d’abord.', '• You are not in voice: join a channel first.'),
    t('• Je suis dans un autre vocal avec du monde : rejoins-nous ou attends.', '• I am in another voice channel with people: join us or wait.'),
    t('• Je ne viens pas ou je reste muet : un modérateur doit m’autoriser à voir le salon vocal, à m’y connecter et à y parler.', '• I do not come or stay silent: a moderator must allow me to see the voice channel, connect and speak there.')
  ].join('\n')
}
