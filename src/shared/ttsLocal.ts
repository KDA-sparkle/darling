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
}

export const TTS_LOCAL = {
  state: 'ttsvoice:state',
  download: 'ttsvoice:download',
  cancel: 'ttsvoice:cancel',
  remove: 'ttsvoice:remove',
  event: 'ttsvoice:event'
} as const

export interface TtsLocalApi {
  state(): Promise<TtsLocalState[]>
  /** Starts or resumes; progress comes through `onEvent`. */
  download(id: string): Promise<TtsLocalState[]>
  cancel(id: string): Promise<TtsLocalState[]>
  remove(id: string): Promise<TtsLocalState[]>
  onEvent(cb: (s: TtsLocalState[]) => void): () => void
}
