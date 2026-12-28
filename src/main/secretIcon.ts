import { app } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { log } from './logging'

// The ultra-rare easter egg swaps the app icon everywhere it can: the window
// (and thus the running taskbar icon) is handled where the BrowserWindow is
// built; this module resolves the on-disk .ico and rewrites the Windows
// shortcuts (Desktop, Start Menu, pinned taskbar) so the desktop icon changes
// too. A GIF can't be a Windows icon, so a frozen frame is shipped as secret.ico.

/** Absolute path of a shipped .ico by file name, or null if it is not on disk. */
export function secretIconPath(file = 'secret.ico'): string | null {
  const p = app.isPackaged
    ? join(process.resourcesPath, file)
    : join(app.getAppPath(), 'resources', file)
  return existsSync(p) ? p : null
}

/** Where the shortcuts took their icon from before a skin: the installed exe. */
export function normalIconPath(): string | null {
  if (app.isPackaged) return process.execPath
  const p = join(app.getAppPath(), 'build', 'icon.ico')
  return existsSync(p) ? p : null
}

/** Points the app's Windows shortcuts at the given .ico. Best-effort, silent. */
export function applySecretShortcuts(ico: string | null): void {
  if (process.platform !== 'win32') return
  if (!ico) return
  const lnks = [
    join(app.getPath('desktop'), 'Darling.lnk'),
    join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Darling.lnk'),
    join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar', 'Darling.lnk')
  ].filter((p) => existsSync(p))
  if (lnks.length === 0) return

  const esc = (s: string): string => s.replace(/'/g, "''")
  const list = lnks.map((p) => `'${esc(p)}'`).join(',')
  // Rewrite each shortcut's IconLocation, then nudge the shell icon cache.
  const ps =
    `$ico='${esc(ico)}';$sh=New-Object -ComObject WScript.Shell;` +
    `foreach($l in @(${list})){try{$s=$sh.CreateShortcut($l);$s.IconLocation=$ico+',0';$s.Save()}catch{}};` +
    `try{& ie4uinit.exe -show}catch{}`
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
    { windowsHide: true, timeout: 15000 },
    (err) => {
      if (err) log.warn('[secret] shortcut icon rewrite failed:', err.message)
      else log.info(`[secret] shortcut icons updated (${lnks.length})`)
    }
  )
}
