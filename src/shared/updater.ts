// Contract for the auto-updater + log access (electron-updater + electron-log).

export type UpStatus =
  | 'idle'
  | 'dev' // running unpackaged: no update feed
  | 'checking'
  | 'uptodate'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpState {
  status: UpStatus
  currentVersion: string
  newVersion: string | null
  /** download progress 0..100 while downloading */
  progress: number | null
  error: string | null
  /** absolute path of the main log file (for display / support) */
  logFile: string | null
}

export const UP = {
  getState: 'up:getState',
  check: 'up:check',
  install: 'up:install',
  openLogs: 'up:openLogs',
  event: 'up:event'
} as const

export interface UpApi {
  getState(): Promise<UpState>
  /** manual check; resolves with the latest state */
  check(): Promise<UpState>
  /** quit and install a downloaded update */
  install(): Promise<void>
  /** reveal the log file in the OS file manager */
  openLogs(): Promise<void>
  onEvent(cb: (s: UpState) => void): () => void
}
