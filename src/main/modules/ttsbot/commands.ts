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
    }
  ]
  return withSay ? [say, ...rest] : rest
}

export type Reply =
  | 'queued' | 'busy' | 'full' | 'empty' | 'off' | 'not-in-voice' | 'not-with-bot'
  | 'no-view' | 'no-connect' | 'no-speak' | 'unsupported' | 'channel-full' | 'afk' | 'failed'
  | 'joined' | 'already' | 'elsewhere' | 'left' | 'not-connected'
  | 'skipped' | 'nothing' | 'stopped' | 'voice-set' | 'language-set' | 'voice-reset' | 'voice-unknown' | 'voice-none' | 'voice-only' | 'member-full'

/** French then English; {x} is a channel, a voice or a language. */
const REPLIES: Record<Reply, [string, string]> = {
  queued: ['Ajouté à la file de lecture.', 'Added to the reading queue.'],
  busy: ['Le bot lit déjà dans un autre salon vocal.', 'The bot is already reading in another voice channel.'],
  full: ['La file de lecture est pleine, réessaie dans un instant.', 'The queue is full, try again in a moment.'],
  empty: ['Il n’y a rien à lire dans ce texte.', 'There is nothing to read in that text.'],
  off: ['Cette commande est désactivée ici.', 'This command is turned off here.'],
  'not-in-voice': ['Rejoins d’abord un salon vocal.', 'Join a voice channel first.'],
  'not-with-bot': ['Il faut être dans le même salon vocal que le bot.', 'You need to be in the same voice channel as the bot.'],
  'no-view': ['Le bot ne voit pas ton salon vocal.', 'The bot cannot see your voice channel.'],
  'no-connect': ['Le bot n’a pas le droit de se connecter à ton salon vocal.', 'The bot is not allowed to connect to your voice channel.'],
  'no-speak': ['Le bot n’a pas le droit de parler dans ton salon vocal.', 'The bot is not allowed to speak in your voice channel.'],
  unsupported: ['Les salons de conférence ne sont pas pris en charge.', 'Stage channels are not supported.'],
  'channel-full': ['Ton salon vocal est plein.', 'Your voice channel is full.'],
  afk: ['Le bot ne lit pas dans le salon AFK.', 'The bot does not read in the AFK channel.'],
  failed: ['Impossible de lire pour le moment.', 'Cannot read right now.'],
  joined: ['J’arrive.', 'On my way.'],
  already: ['Je suis déjà dans ton salon vocal.', 'I am already in your voice channel.'],
  elsewhere: ['Je suis déjà dans « {x} » avec du monde.', 'I am already in “{x}” with people.'],
  left: ['Je quitte le salon vocal.', 'Leaving the voice channel.'],
  'not-connected': ['Je ne suis dans aucun salon vocal.', 'I am not in a voice channel.'],
  skipped: ['Message passé.', 'Skipped.'],
  nothing: ['Rien n’est en cours de lecture.', 'Nothing is being read.'],
  stopped: ['Lecture arrêtée et file vidée.', 'Stopped, and the queue is empty.'],
  'voice-set': ['Voix enregistrée : {x}.', 'Voice saved: {x}.'],
  'language-set': ['Langue enregistrée : {x}. Elle a plusieurs voix, à choisir avec l’option « voix ».', 'Language saved: {x}. It has several voices, pick one with the “voice” option.'],
  'voice-only': ['Langue enregistrée : {x}. Une seule voix existe pour elle, elle est choisie.', 'Language saved: {x}. It has a single voice, now selected.'],
  'member-full': ['Tu as déjà 5 messages en attente, laisse le bot les lire.', 'You already have 5 messages waiting, let the bot read them.'],
  'voice-reset': ['Tu utilises de nouveau la voix par défaut du serveur.', 'You are back to the server default voice.'],
  'voice-unknown': ['Choix inconnu, prends-en un dans la liste.', 'Unknown choice, pick one from the list.'],
  'voice-none': ['Choisis une langue, une voix, ou la voix par défaut.', 'Pick a language, a voice, or the default voice.']
}

export const replyText = (r: Reply, locale: string, x = ''): string =>
  REPLIES[r][locale.startsWith('fr') ? 0 : 1].replace('{x}', () => x)
