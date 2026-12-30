// Every natural voice of the TTS bot, one line each: the free ones computed on this
// computer and the paid ones that are only shown, locked. Pure data, read by the
// main process and the interface. A new voice is one line here and its description
// in i18n.ts (tts.local.about.<name> or tts.locked.about.<name>).

export type TtsEngineId = 'pocket-french' | 'pocket-french-hd' | 'supertonic-3'

export interface FreeVoice {
  id: `n:${string}`
  name: string
  /** What Discord and the menus show, when it says more than the name. */
  label?: string
  engine: TtsEngineId
  /** A file of the engine, or the number of the voice inside its voice file. */
  file: string
}

export interface LockedVoice {
  id: `p:${string}`
  name: string
  provider: string
  /** Official page where the voice can be heard: the only addresses that are ever opened. */
  listen: `https://${string}`
}

export const FREE_VOICES: readonly FreeVoice[] = [
  { id: 'n:estelle', name: 'Estelle', engine: 'pocket-french', file: 'estelle.safetensors' },
  { id: 'n:javert', name: 'Javert', label: 'Javert (accent)', engine: 'pocket-french', file: 'javert.safetensors' },
  { id: 'n:estelle-hd', name: 'Estelle HD', engine: 'pocket-french-hd', file: 'estelle.safetensors' },
  { id: 'n:jeanne', name: 'Jeanne', engine: 'supertonic-3', file: '0' },
  { id: 'n:lison', name: 'Lison', engine: 'supertonic-3', file: '1' },
  { id: 'n:odile', name: 'Odile', engine: 'supertonic-3', file: '4' },
  { id: 'n:robin', name: 'Robin', engine: 'supertonic-3', file: '5' },
  { id: 'n:gustave', name: 'Gustave', engine: 'supertonic-3', file: '6' },
  { id: 'n:timothee', name: 'Timothée', engine: 'supertonic-3', file: '8' }
]

const GRADIUM = 'https://docs.gradium.ai/guides/voices/flagship-voices#french'
const AZURE = 'https://speech.microsoft.com/portal/voicegallery'

export const LOCKED_VOICES: readonly LockedVoice[] = [
  { id: 'p:clemence', name: 'Clémence', provider: 'Gradium', listen: GRADIUM },
  { id: 'p:lucien', name: 'Lucien', provider: 'Gradium', listen: GRADIUM },
  { id: 'p:vivienne', name: 'Vivienne HD', provider: 'Microsoft Azure', listen: AZURE },
  { id: 'p:remy', name: 'Rémy HD', provider: 'Microsoft Azure', listen: AZURE }
]

/** Every `p:` id is locked, known or not: a typo unlocks nothing. */
export const isLockedVoice = (id: unknown): boolean => typeof id === 'string' && id.startsWith('p:')

/** The engine that computes a natural voice, or `default` for online and system voices. */
export const engineOf = (voiceId: string): TtsEngineId | 'default' => FREE_VOICES.find((v) => v.id === voiceId)?.engine ?? 'default'

/** Engines whose licence asks to say, where the voice is heard, that a machine made it. */
export const needsSpokenNotice = (voiceId: string): boolean => engineOf(voiceId) === 'supertonic-3'
