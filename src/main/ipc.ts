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
  setEntrySecret,
  setEntryToken
} from './vault'
import { onVaultProblem, vaultProblems } from './vaultFile'
import { refreshViaSession } from './token-login'
import { hub } from './selfbot/hub'

// Silently re-mint an account's token from its persistent web session, then
// store the fresh token (and renewed cookie). Shared by the manual "Reconnect"
// button and the hub's automatic reconnect when Discord kills a live token.
async function refreshAccountToken(
  id: string,
  parent: BrowserWindow | null
): Promise<{ ok: boolean; token?: string; error?: string }> {
  const partition = revealEntryPartition(id)
  if (!partition) return { ok: false, error: 'no-session' }
  const res = await refreshViaSession(partition, parent)
  if (!res.ok || !res.token) return { ok: false, error: res.error ?? 'refresh-failed' }
  setEntryToken(id, res.token)
  if (res.cookie) setEntrySecret(id, 'cookie', res.cookie)
  return { ok: true, token: res.token }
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

  ipcMain.handle(IPC.vaultProblems, () => vaultProblems())
  onVaultProblem((p) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.vaultProblem, p)
  })
  ipcMain.handle(IPC.vaultList, () => listEntries())
  ipcMain.handle(
    IPC.vaultAdd,
    (_e, label: string, token: string, username: string | null, cookie: string | null, partition: string | null) =>
      addEntry(label, token, username, cookie, partition)
  )
  ipcMain.handle(IPC.vaultReveal, (_e, id: string) => revealEntry(id))
  ipcMain.handle(IPC.vaultRemove, (_e, id: string) => removeEntry(id))
  ipcMain.handle(IPC.vaultSetToken, (_e, id: string, token: string) => setEntryToken(id, token))
  ipcMain.handle(IPC.vaultSetCookie, (_e, id: string, cookie: string) =>
    setEntrySecret(id, 'cookie', cookie)
  )
  ipcMain.handle(IPC.vaultRevealCookie, (_e, id: string) => revealEntrySecret(id, 'cookie'))
  // Silent token refresh from the account's persistent web session. On success
  // the fresh token (and renewed cf_clearance) replace the stored ones, so the
  // modules can reconnect without the user pasting or logging in again.
  ipcMain.handle(IPC.vaultRefresh, async (e, id: string): Promise<{ ok: boolean; error?: string }> => {
    const parent = BrowserWindow.fromWebContents(e.sender)
    const res = await refreshAccountToken(id, parent)
    return res.ok ? { ok: true } : { ok: false, error: res.error }
  })

  // Automatic silent reconnect: when the shared selfbot login is rejected as
  // invalid, the hub asks here for a fresh token minted from the account's web
  // session, deduped per account. Returns null when the account has no session
  // or it has expired too (then the user re-logs in once, like a real client).
  hub.setRefresher(async (accountId: string): Promise<string | null> => {
    const res = await refreshAccountToken(accountId, null)
    return res.ok && res.token ? res.token : null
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
