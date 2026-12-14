import { app, BrowserWindow, ipcMain } from 'electron'
import { IPC, type AppInfo } from '@shared/ipc'
import type { Settings } from '@shared/settings'
import { readSettings, writeSettings } from './store'
import { applyDesktopSettings } from './desktop'
import {
  addEntry,
  encryptionAvailable,
  listEntries,
  removeEntry,
  revealEntry,
  revealEntrySecret,
  setEntrySecret
} from './vault'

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
    return next
  })

  ipcMain.handle(IPC.vaultList, () => listEntries())
  ipcMain.handle(IPC.vaultAdd, (_e, label: string, token: string, username: string | null, cookie: string | null) =>
    addEntry(label, token, username, cookie)
  )
  ipcMain.handle(IPC.vaultReveal, (_e, id: string) => revealEntry(id))
  ipcMain.handle(IPC.vaultRemove, (_e, id: string) => removeEntry(id))
  ipcMain.handle(IPC.vaultSetCookie, (_e, id: string, cookie: string) =>
    setEntrySecret(id, 'cookie', cookie)
  )
  ipcMain.handle(IPC.vaultRevealCookie, (_e, id: string) => revealEntrySecret(id, 'cookie'))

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
