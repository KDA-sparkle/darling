// Contract of the notification center: the main process follows the module logs
// and sends the desktop notifications, the page only shows and configures them.
import type { ModuleId } from './modules'

/** Same id as electron-builder's appId: the installed shortcuts carry it. */
export const APP_ID = 'dev.darling.desktop'

export const NC = { get: 'nc:get', set: 'nc:set', test: 'nc:test', item: 'nc:item' } as const

export interface NotifSettings {
  desktop: boolean
  muted: ModuleId[]
  errorsOnlyDesktop: boolean
}

export interface NotifItem {
  module: ModuleId
  level: string
  text: string
  /** Where it happened: server, streamer, task. */
  context?: string | null
  at: number
}

/** The settings the old page kept. Its tracker tick only hid the feed: the
 *  tracker's reminders kept coming, so that mute is not carried over. */
export function fromPageSettings(raw: string): Partial<NotifSettings> {
  const old = JSON.parse(raw) as Partial<NotifSettings>
  return Array.isArray(old.muted) ? { ...old, muted: old.muted.filter((m) => m !== 'tracker') } : old
}

export interface NotifState {
  settings: NotifSettings
  /** False until settings were saved once: the page hands over its old ones. */
  stored: boolean
  feed: NotifItem[]
  supported: boolean
  /** Windows switch that drops the notifications, when it can be read. */
  blocked: 'all' | 'app' | null
}

export interface NotifApi {
  get(): Promise<NotifState>
  set(patch: Partial<NotifSettings>): Promise<NotifSettings>
  test(): Promise<{ ok: boolean; error?: string }>
  onItem(cb: (item: NotifItem) => void): () => void
}
