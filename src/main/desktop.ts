import { app, BrowserWindow, Menu, Tray, nativeImage, powerSaveBlocker } from 'electron'
import appIcon from '../../resources/icon.png?asset'
import type { Settings } from '@shared/settings'
import { readSettings } from './store'
import { log } from './logging'

/**
 * Background behaviour: tray icon, "X hides instead of quitting", start with
 * Windows (hidden in the tray) and keeping the PC awake. All opt-in.
 */

const HIDDEN_ARG = '--hidden'

let getWindow: () => BrowserWindow | null = () => null
let reopen: (() => void) | null = null
let tray: Tray | null = null
let blockerId: number | null = null
let quitting = false
// Last value pushed to Windows. The login item is only written when the setting
// changes, so disabling Darling in the Task Manager is never undone at startup.
let loginItem: boolean | null = null

export function showMainWindow(): void {
  const w = getWindow()
  if (!w || w.isDestroyed()) {
    if (!quitting) reopen?.()
    return
  }
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
}

function trayImage(): Electron.NativeImage {
  const source = nativeImage.createFromPath(appIcon)
  const image = nativeImage.createEmpty()
  for (const scaleFactor of [1, 1.25, 1.5, 2]) {
    const size = 16 * scaleFactor
    const buffer = source.resize({ width: size, height: size, quality: 'best' }).toPNG()
    image.addRepresentation({ scaleFactor, width: size, height: size, buffer })
  }
  return image
}

/** For an exit that runs no quit handler: Windows would keep a dead icon. */
export function removeTray(): void {
  tray?.destroy()
  tray = null
}

function applyTray(s: Settings): void {
  if (!s.closeToTray && !s.launchAtLogin) {
    tray?.destroy()
    tray = null
    return
  }
  if (!tray) {
    tray = new Tray(trayImage())
    tray.setToolTip('Darling')
    tray.on('click', showMainWindow)
  }
  const fr = s.lang === 'fr'
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: fr ? 'Ouvrir Darling' : 'Open Darling', click: showMainWindow },
      { type: 'separator' },
      { label: fr ? 'Quitter' : 'Quit', click: () => app.quit() }
    ])
  )
}

function applyKeepAwake(on: boolean): void {
  if (on && blockerId === null) {
    // Stops automatic sleep only: the screen may still turn off.
    blockerId = powerSaveBlocker.start('prevent-app-suspension')
  } else if (!on && blockerId !== null) {
    powerSaveBlocker.stop(blockerId)
    blockerId = null
  }
}

function applyLoginItem(on: boolean): void {
  const changed = loginItem !== null && loginItem !== on
  loginItem = on
  // In dev this would register the bare Electron binary.
  if (!changed || !app.isPackaged) return
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: [HIDDEN_ARG] })
}

/** Apply the current settings. Called at startup and after every change. */
export function applyDesktopSettings(s: Settings): void {
  const steps: [string, () => void][] = [
    ['tray', () => applyTray(s)],
    ['keep-awake', () => applyKeepAwake(s.keepAwake)],
    ['login item', () => applyLoginItem(s.launchAtLogin)]
  ]
  for (const [name, run] of steps) {
    try {
      run()
    } catch (e) {
      log.error(`[desktop] ${name} failed`, e)
    }
  }
}

export function setupDesktop(windowGetter: () => BrowserWindow | null, reopenWindow?: () => void): void {
  reopen = reopenWindow ?? null
  getWindow = windowGetter
  // Fires before windows close, including for updater installs.
  app.on('before-quit', () => {
    quitting = true
  })
  applyDesktopSettings(readSettings())
}

/** True when Windows started us at login: stay in the tray, if there is one. */
export function startsHidden(): boolean {
  return tray !== null && process.argv.includes(HIDDEN_ARG)
}

/** Make the window's X hide it instead, when the user asked for that. */
export function hideOnClose(win: BrowserWindow): void {
  win.on('close', (e) => {
    if (quitting || !tray || !readSettings().closeToTray) return
    e.preventDefault()
    win.hide()
  })
}
