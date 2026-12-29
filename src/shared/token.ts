// Automatic token acquisition for the selfbot modules.
//
// Two mechanisms, both strictly local to this machine and this user's own
// account; the captured token only ever goes into the OS-encrypted vault:
//   - login   : a Discord login window whose own authenticated API request
//               reveals the user token. Its browser session is kept alive in a
//               PERSISTENT per-account partition (cookies stay on disk, like a
//               browser that never signs out), so a dead token can later be
//               refreshed silently without asking for the password again.
//               Contains no credential-extraction code, so it is safe to ship
//               in the open source.
//   - local   : reading the token from a Discord desktop client already
//               installed on this PC. This is the same technique token
//               grabbers use, so it lives in an OPTIONAL file that is kept out
//               of the repository (see token-local-import.cjs + .gitignore).
//               The app loads it only if that file is present; otherwise the
//               feature reports itself unavailable and the app still builds.

export interface CapturedUser {
  token: string
  username: string | null
  userId: string | null
  avatar: string | null
  /** Where the token came from. */
  source: 'login' | 'local'
  /** Human label for the origin client, e.g. "Discord", "Discord Canary". */
  origin?: string
  /** cf_clearance cookie captured alongside the token (login flow only). */
  cookie?: string | null
  /** Persistent session partition that holds the live web login, so the token
   *  can be refreshed silently later. Set by the login flow only. */
  partition?: string | null
}

export const TOKEN = {
  loginCapture: 'token:loginCapture',
  localAvailable: 'token:localAvailable',
  localScan: 'token:localScan'
} as const

export type TokenResult =
  | { ok: true; user: CapturedUser }
  | { ok: false; error: string }

export type TokenScanResult =
  /** truncated: Discord asked to slow down, the scan stopped before the end. */
  | { ok: true; users: CapturedUser[]; truncated?: boolean }
  | { ok: false; error: string }

export interface TokenApi {
  /** Open an ephemeral Discord login window and capture the resulting token. */
  loginCapture(): Promise<TokenResult>
  /** Whether the optional local-import module is present in this build. */
  localAvailable(): Promise<boolean>
  /** Read + validate tokens from Discord clients installed on this machine. */
  localScan(): Promise<TokenScanResult>
}
