// Contract of the voices that run on this computer and are downloaded on demand.

export type TtsLocalError = 'network' | 'hash' | 'disk' | 'unknown'
/** Why a message asked from such a voice was read by another one. */
export type TtsLocalFailure = 'local-missing' | 'local-failed' | 'local-slow'

export interface TtsLocalState {
  id: string
  /** False where the engine cannot run (system or processor). */
  supported: boolean
  /** `partial`: a download was cut and can go on. */
  status: 'absent' | 'partial' | 'downloading' | 'installed' | 'removing'
  /** The program shipped with the app does not start on this system. */
  broken: boolean
  /** Free bytes the download asks for, margin included. */
  needed: number
  /** Bytes. */
  received: number
  total: number
  error: TtsLocalError | null
  voices: { id: string; label: string }[]
  /** Only for an engine whose licence must be accepted before its download. */
  licence?: 'needed' | 'accepted'
}

export const TTS_LOCAL = {
  state: 'ttsvoice:state',
  download: 'ttsvoice:download',
  cancel: 'ttsvoice:cancel',
  remove: 'ttsvoice:remove',
  accept: 'ttsvoice:accept',
  licence: 'ttsvoice:licence',
  listen: 'ttsvoice:listen',
  event: 'ttsvoice:event'
} as const

export interface TtsLocalApi {
  state(): Promise<TtsLocalState[]>
  /** Starts or resumes; progress comes through `onEvent`. */
  download(id: string): Promise<TtsLocalState[]>
  cancel(id: string): Promise<TtsLocalState[]>
  remove(id: string): Promise<TtsLocalState[]>
  /** The user accepted the licence of this engine. */
  accept(id: string): Promise<TtsLocalState[]>
  /** Full text of that licence, shipped with the app. */
  licence(id: string): Promise<string>
  /** Opens the official page of a locked voice in the browser; false for anything else. */
  listen(voiceId: string): Promise<boolean>
  onEvent(cb: (s: TtsLocalState[]) => void): () => void
}
