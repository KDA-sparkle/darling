// Contract for the GIF Favorites Transfer module. Copies the favorited GIFs of
// one vault account (source) onto another vault account (target).
//
// Both accounts log in through the shared selfbot hub with their vault entry
// (never a pasted token). Favorites live in Discord's protobuf "frecency"
// settings blob (GET/PATCH /users/@me/settings-proto/2): only the favorite-GIFs
// map is touched, everything else in the target's blob is kept byte for byte.
// The transfer is a MERGE: the target keeps all its GIFs, the source's missing
// ones are appended after them. The target's blob is backed up locally before
// every write and can be restored.
//
// Drives Discord *user* tokens through discord.js-selfbot-v13 (ToS, ban risk)
// → needsToken:true.

export interface GftAccountRef {
  id: string
  label: string
  username: string | null
}

export interface GftLog {
  level: 'info' | 'ok' | 'warn' | 'error'
  text: string
  at: number
}

export interface GftPreview {
  /** GIFs favorited on the source. */
  sourceCount: number
  /** GIFs already favorited on the target. */
  targetCount: number
  /** Source GIFs the target does not have yet (what a transfer would add). */
  newCount: number
  at: number
}

export interface GftBackup {
  accountId: string
  file: string
  at: number
}

export interface GftState {
  accounts: GftAccountRef[]
  sourceId: string | null
  targetId: string | null
  /** A preview / transfer / restore is running. */
  busy: boolean
  preview: GftPreview | null
  /** Latest local backup of the target's settings blob, if any. */
  lastBackup: GftBackup | null
  logs: GftLog[]
}

export const GFT = {
  getState: 'gft:getState',
  setSource: 'gft:setSource',
  setTarget: 'gft:setTarget',
  preview: 'gft:preview',
  transfer: 'gft:transfer',
  restore: 'gft:restore',
  openFolder: 'gft:openFolder',
  clearLog: 'gft:clearLog',
  event: 'gft:event'
} as const

export interface GftApi {
  getState(): Promise<GftState>
  setSource(id: string | null): Promise<GftState>
  setTarget(id: string | null): Promise<GftState>
  /** Read both accounts and count what a transfer would add (no write). */
  preview(): Promise<GftState>
  /** Merge the source's favorite GIFs into the target's. */
  transfer(): Promise<GftState>
  /** Write the target's latest backup back to Discord. */
  restore(): Promise<GftState>
  openFolder(): Promise<void>
  clearLog(): Promise<GftState>
  onEvent(cb: (s: GftState) => void): () => void
}
