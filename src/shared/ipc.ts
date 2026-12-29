import type { Settings } from './settings'
import type { TokenApi } from './token'

// Metadata about a stored credential. The token value itself is never part of
// metadata, it is only ever returned by an explicit vault:reveal call.
export interface VaultEntryMeta {
  id: string
  label: string
  username: string | null
  createdAt: number
  /** Whether this account has a saved cf_clearance cookie bound to it. */
  hasCookie: boolean
  /** Whether this account has a saved activity fingerprint bound to it. */
  hasFingerprint: boolean
  /** Whether this account has a persistent web session that can refresh its
   *  token silently (no password re-entry) when Discord invalidates it. */
  hasSession: boolean
  /** When the token was last set (ms), when known. */
  mintedAt?: number
  /** Last successful login with this token (ms), when known. */
  lastOkAt?: number
  /** Discord refused this token and no fresh one could be obtained. */
  revoked?: boolean
  /** The entry no longer reads correctly; it is kept as it is. */
  corrupt?: boolean
}

export type VaultName = 'accounts' | 'bots'

/** A token vault or secret-bearing file that could not be used as is. Carries no secret. */
export interface VaultProblem {
  /** Unique per incident since launch. */
  id: number
  /** A vault, or the id of the module owning the file. */
  vault: string
  /** File name, to tell the user what to rename. */
  base: string
  kind: 'restored' | 'corrupt' | 'unreadable' | 'write' | 'backup' | 'restore' | 'reenter' | 'reenterCookie' | 'reenterFingerprint' | 'noKey'
  /** File name of the copy kept aside, next to the vault. */
  copy?: string
  /** Sent again with the same id once solved. */
  settled?: boolean
}

export interface AppInfo {
  version: string
  platform: string
  electron: string
  /** Whether OS-backed encryption is available for the vault. */
  encryptionAvailable: boolean
}

export const IPC = {
  appInfo: 'app:info',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  vaultList: 'vault:list',
  vaultAdd: 'vault:add',
  vaultReveal: 'vault:reveal',
  vaultRemove: 'vault:remove',
  vaultSetCookie: 'vault:setCookie',
  vaultRevealCookie: 'vault:revealCookie',
  vaultSetToken: 'vault:setToken',
  vaultRefresh: 'vault:refresh',
  vaultProblems: 'vault:problems',
  vaultProblem: 'vault:problem',
  winMinimize: 'win:minimize',
  winMaximizeToggle: 'win:maximizeToggle',
  winClose: 'win:close',
  winIsMaximized: 'win:isMaximized',
  winMaximizedChanged: 'win:maximizedChanged'
} as const

// Shape of the bridge exposed on window.api (see preload + api.d.ts).
export interface SuiteApi {
  getAppInfo(): Promise<AppInfo>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  vault: {
    list(): Promise<VaultEntryMeta[]>
    add(
      label: string,
      token: string,
      username?: string | null,
      cookie?: string | null,
      partition?: string | null
    ): Promise<VaultEntryMeta[]>
    reveal(id: string): Promise<string | null>
    remove(id: string): Promise<VaultEntryMeta[]>
    /** Replace the token of an existing account, keeping its label and secrets. */
    setToken(id: string, token: string): Promise<VaultEntryMeta[]>
    /** Set (or replace) the cf_clearance cookie bound to an existing account. */
    setCookie(id: string, cookie: string): Promise<VaultEntryMeta[]>
    /** Reveal the cf_clearance cookie bound to an account, or null. */
    revealCookie(id: string): Promise<string | null>
    /** Refresh a dead token silently from the account's persistent web session
     *  (no password re-entry). Updates the stored token/cookie on success. */
    refresh(id: string): Promise<{ ok: boolean; error?: string }>
    /** Vault file problems met since launch, then each new one as it happens. */
    problems(): Promise<VaultProblem[]>
    onProblem(cb: (problem: VaultProblem) => void): () => void
  }
  token: TokenApi
  window: {
    minimize(): void
    maximizeToggle(): void
    close(): void
    isMaximized(): Promise<boolean>
    onMaximizedChanged(cb: (maximized: boolean) => void): () => void
  }
}
