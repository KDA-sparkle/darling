// Contract for the Lyrics module (port of the "Lyrics Manager" selfbot script).
// Search a song, start it, and the dynamic value {custom_lyrics} follows its
// lyrics line by line (plus {lyrics_song} = "Artist - Title"). Use them in any
// Rich Presence text field. Lyrics come from LRCLIB (lrclib.net), a free public
// lyrics API: no account, no key, no Spotify/YouTube login → needsToken:false.

export interface LyTrack {
  id: number
  name: string
  artist: string
  album: string
  /** Seconds. */
  duration: number
  /** Time-synced lyrics available (line by line at the right moment). */
  synced: boolean
  /** Plain lyrics only, shown one line every `plainIntervalSec`. */
  plain: boolean
  instrumental: boolean
}

export interface LyLine {
  /** Start time in ms (null for plain, unsynced lyrics). */
  t: number | null
  text: string
}

export interface LyConfig {
  /** Start again from the top when the song ends. */
  loop: boolean
  /** Shift the synced lyrics, in ms (positive = later). */
  offsetMs: number
  /** For unsynced lyrics: seconds per line. */
  plainIntervalSec: number
}

export interface LyPlayback {
  track: LyTrack | null
  running: boolean
  /** Playback position in ms. */
  positionMs: number
  /** Total length in ms used for the timeline. */
  lengthMs: number
  lines: LyLine[]
  /** Index of the current line in `lines` (-1 before the first one). */
  lineIndex: number
}

export interface LyLog {
  level: string
  text: string
  at: number
}

export interface LyState {
  config: LyConfig
  searching: boolean
  results: LyTrack[]
  /** i18n key of the last search/load problem, or null. */
  error: string | null
  playback: LyPlayback
  logs: LyLog[]
}

export const LY = {
  getState: 'ly:getState',
  search: 'ly:search',
  start: 'ly:start',
  stop: 'ly:stop',
  restart: 'ly:restart',
  setConfig: 'ly:setConfig',
  clearLog: 'ly:clearLog',
  event: 'ly:event'
} as const

export interface LyApi {
  getState(): Promise<LyState>
  search(query: string): Promise<LyState>
  /** Load the lyrics of a search result and start following them. */
  start(trackId: number): Promise<LyState>
  stop(): Promise<LyState>
  /** Back to the first line of the current song. */
  restart(): Promise<LyState>
  setConfig(patch: Partial<LyConfig>): Promise<LyState>
  clearLog(): Promise<LyState>
  onEvent(cb: (s: LyState) => void): () => void
}

export const LY_DEFAULT_CONFIG: LyConfig = {
  loop: true,
  offsetMs: 0,
  plainIntervalSec: 15
}

/** The dynamic value keys this module provides. */
export const LY_KEY_LINE = 'custom_lyrics'
export const LY_KEY_SONG = 'lyrics_song'
