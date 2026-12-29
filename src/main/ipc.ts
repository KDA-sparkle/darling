import { app, BrowserWindow, ipcMain } from 'electron'
import { IPC, type AppInfo } from '@shared/ipc'
import type { Settings, SecretSkin } from '@shared/settings'
import appIcon from '../../resources/icon.png?asset'
import { readSettings, writeSettings } from './store'
import { applyDesktopSettings } from './desktop'
import { secretIconPath, normalIconPath, applySecretShortcuts } from './secretIcon'
import {
  addEntry,
  encryptionAvailable,
  listEntries,
  removeEntry,
  revealEntry,
  revealEntryPartition,
  revealEntrySecret,
  markEntry,
  patchEntry,
  readToken,
  setEntrySecret,
  setEntryToken
} from './vault'
import { onVaultProblem, vaultProblems } from './vaultFile'
import { refreshViaSession } from './token-login'
import { hub } from './selfbot/hub'
import { userIdFromToken } from './auth/tokenShape'
import { guarded } from './auth/sender'
import { idArg, optText, partitionArg, text, tokenArg } from './auth/input'
import { authEvent, newCorr } from './auth/diagnostics'
import { fp } from './auth/fingerprint'

type RefreshResult = { ok: boolean; token?: string; error?: string }

// Silently re-mint an account's token from its persistent web session, then
// store the fresh token (and renewed cookie). The ONE refresh owner: the manual
// "Reconnect" button and the hub's automatic reconnect both come here, and a
// second caller joins the refresh already running for that account.
const refreshing = new Map<string, Promise<RefreshResult>>()
function refreshAccountToken(id: string, parent: BrowserWindow | null): Promise<RefreshResult> {
  const running = refreshing.get(id)
  if (running) return running
  const run = doRefreshAccountToken(id, parent).finally(() => {
    if (refreshing.get(id) === run) refreshing.delete(id)
  })
  refreshing.set(id, run)
  return run
}

async function doRefreshAccountToken(id: string, parent: BrowserWindow | null): Promise<RefreshResult> {
  const corr = newCorr()
  const partition = revealEntryPartition(id)
  const stored = readToken(id, corr)
  const prevFp = stored.ok ? fp(stored.token) : null
  const done = (res: RefreshResult, newFp: string | null = null): RefreshResult => {
    authEvent({
      severity: res.ok ? 'info' : 'warn',
      component: 'ipc',
      operation: 'refresh-account',
      corr,
      accountId: id,
      fp: newFp,
      prevFp,
      partitionPresent: !!partition,
      recoveryAction: 'session-refresh',
      recoveryResult: res.ok ? 'ok' : res.error ?? 'refresh-failed'
    })
    return res
  }
  if (!partition) return done({ ok: false, error: 'no-session' })
  // The account the stored token belongs to: a token minted for another one
  // (the web session was switched) is refused instead of overwriting it.
  const expected = userIdFromToken(stored.ok ? stored.token : null)
  const res = await refreshViaSession(partition, parent, expected, corr, id)
  if (!res.ok || !res.token) return done({ ok: false, error: res.error ?? 'refresh-failed' })
  // token + cookie land together, in one document and one write
  patchEntry(id, res.cookie ? { token: res.token, cookie: res.cookie } : { token: res.token }, corr)
  return done({ ok: true, token: res.token }, fp(res.token))
}

// What the hub learns about a login lands on the vault entry: lastOkAt,
// lastFailAt, and revokedAt once Discord refused the token for good. Throttled
// per account, so a flapping connection does not rewrite the file in a loop.
const MARK_EVERY_MS = 10 * 60 * 1000
const lastMark = new Map<string, number>()
function onHubAuth(ev: { accountId: string; outcome: 'ok' | 'fail' | 'revoked' }): void {
  const key = `${ev.accountId}:${ev.outcome}`
  const now = Date.now()
  if (ev.outcome !== 'revoked' && now - (lastMark.get(key) ?? 0) < MARK_EVERY_MS) return
  lastMark.set(key, now)
  // the success that follows a refusal lifts it: never held back by the throttle
  if (ev.outcome === 'revoked') lastMark.delete(`${ev.accountId}:ok`)
  markEntry(ev.accountId, ev.outcome)
}

// Swap the running app icon to match the chosen secret skin, live, so switching
// skin in Settings updates the window + taskbar icon everywhere at once (no
// restart). A skin shows its .ico; 'none' restores the normal app icon. The
// desktop/Start-Menu shortcuts are also re-pointed when a skin is picked.
function applySkinIcon(skin: SecretSkin): void {
  const ico = skin === 's1b' ? secretIconPath('secret.ico') : skin === 's500k' ? secretIconPath('secret500k.ico') : null
  // Pass the path straight to setIcon (what the window's `icon:` option does):
  // Electron loads .ico/.png natively there, whereas createFromPath on a
  // multi-size .ico can return an empty image and silently skip the update.
  const iconPath = ico ?? appIcon
  for (const w of BrowserWindow.getAllWindows()) {
    try {
      w.setIcon(iconPath)
    } catch {
      /* a window may be closing */
    }
  }
  // back to "Normal", the shortcuts get the app's own icon again
  applySecretShortcuts(ico ?? normalIconPath())
}

export function registerIpc(): void {
  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
    encryptionAvailable: encryptionAvailable()
  }))

  ipcMain.handle(IPC.settingsGet, (): Settings => readSettings())
  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<Settings>): Settings => {
    const next = writeSettings(patch)
    applyDesktopSettings(next)
    if (patch.secretSkin !== undefined) applySkinIcon(next.secretSkin)
    return next
  })

  ipcMain.handle(IPC.vaultProblems, guarded(() => vaultProblems()))
  onVaultProblem((p) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.vaultProblem, p)
  })
  ipcMain.handle(IPC.vaultList, guarded(() => listEntries()))
  ipcMain.handle(
    IPC.vaultAdd,
    guarded((_e, label: unknown, token: unknown, username: unknown, cookie: unknown, partition: unknown) =>
      addEntry(
        text(label ?? '', 200, 'label'),
        tokenArg(token),
        optText(username, 100, 'username'),
        optText(cookie, 8192, 'cookie'),
        partitionArg(partition)
      )
    )
  )
  ipcMain.handle(IPC.vaultReveal, guarded((_e, id: unknown) => revealEntry(idArg(id))))
  ipcMain.handle(IPC.vaultRemove, guarded((_e, id: unknown) => removeEntry(idArg(id))))
  ipcMain.handle(IPC.vaultSetToken, guarded((_e, id: unknown, token: unknown) => setEntryToken(idArg(id), tokenArg(token))))
  ipcMain.handle(
    IPC.vaultSetCookie,
    guarded((_e, id: unknown, cookie: unknown) => setEntrySecret(idArg(id), 'cookie', optText(cookie, 8192, 'cookie') ?? ''))
  )
  ipcMain.handle(IPC.vaultRevealCookie, guarded((_e, id: unknown) => revealEntrySecret(idArg(id), 'cookie')))
  // Silent token refresh from the account's persistent web session. On success
  // the fresh token (and renewed cf_clearance) replace the stored ones, so the
  // modules can reconnect without the user pasting or logging in again.
  ipcMain.handle(
    IPC.vaultRefresh,
    guarded(async (e, id: unknown): Promise<{ ok: boolean; error?: string }> => {
      const parent = BrowserWindow.fromWebContents(e.sender)
      const res = await refreshAccountToken(idArg(id), parent)
      return res.ok ? { ok: true } : { ok: false, error: res.error }
    })
  )

  // Automatic silent reconnect: when the shared selfbot login is rejected as
  // invalid, the hub asks here for a fresh token minted from the account's web
  // session, deduped per account. Returns null when the account has no session
  // or it has expired too (then the user re-logs in once, like a real client).
  // The reason travels with the null, so the account shows the real cause.
  hub.on('auth', onHubAuth)
  hub.setRefresher(async (accountId: string) => {
    const res = await refreshAccountToken(accountId, null)
    return res.ok && res.token ? { token: res.token } : { token: null, error: res.error ?? 'refresh-failed' }
  })

  const win = (e: Electron.IpcMainEvent): BrowserWindow | null =>
    BrowserWindow.fromWebContents(e.sender)

  ipcMain.on(IPC.winMinimize, (e) => win(e)?.minimize())
  ipcMain.on(IPC.winMaximizeToggle, (e) => {
    const w = win(e)
    if (!w) return
    if (w.isMaximized()) w.unmaximize()
    else w.maximize()
  })
  ipcMain.on(IPC.winClose, (e) => win(e)?.close())
  ipcMain.handle(IPC.winIsMaximized, (e) =>
    BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false
  )
}
