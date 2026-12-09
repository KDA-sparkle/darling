import { app, BrowserWindow, ipcMain, shell } from 'electron'
import pkg from 'electron-updater'
import log from 'electron-log/main'
import { UP, type UpState } from '@shared/updater'

const { autoUpdater } = pkg

/**
 * Auto-update (differential, via electron-updater + GitHub Releases) and a
 * persistent main-process log file (electron-log). In dev (unpackaged) there is
 * no update feed, so the updater stays in the 'dev' status and only logging runs.
 *
 * Log file: %APPDATA%/Darling/logs/main.log (Windows), ~/.config or ~/Library on
 * other platforms. Surfaced to the UI via openLogs().
 */
export function setupUpdater(getWindow: () => BrowserWindow | null): () => void {
  // Logging is initialised centrally in setupLogging(); here we just reuse it.
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  let logFile: string | null = null
  try {
    logFile = log.transports.file.getFile().path
  } catch {
    logFile = null
  }

  let state: UpState = {
    status: app.isPackaged ? 'idle' : 'dev',
    currentVersion: app.getVersion(),
    newVersion: null,
    progress: null,
    error: null,
    logFile
  }

  const emit = (): void => {
    const w = getWindow()
    if (w && !w.isDestroyed()) w.webContents.send(UP.event, state)
  }
  const set = (patch: Partial<UpState>): void => {
    state = { ...state, ...patch }
    emit()
  }

  let startTimer: NodeJS.Timeout | null = null
  let pollTimer: NodeJS.Timeout | null = null
  let focusHandler: (() => void) | null = null

  if (app.isPackaged) {
    autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }))
    autoUpdater.on('update-available', (info) =>
      set({ status: 'available', newVersion: info?.version ?? null, progress: 0 })
    )
    autoUpdater.on('update-not-available', () => set({ status: 'uptodate', newVersion: null, progress: null }))
    autoUpdater.on('download-progress', (p) =>
      set({ status: 'downloading', progress: Math.round(p?.percent ?? 0) })
    )
    autoUpdater.on('update-downloaded', (info) =>
      set({ status: 'downloaded', newVersion: info?.version ?? state.newVersion, progress: 100 })
    )
    autoUpdater.on('error', (err) => {
      log.error('[updater]', err)
      set({ status: 'error', error: (err as Error)?.message ?? String(err) })
    })
    // Check shortly after startup, then keep checking live while the app runs:
    // every 10 min, AND whenever the window regains focus (throttled). A release
    // published mid-session is thus picked up within minutes without a restart.
    let lastCheck = 0
    const runCheck = (): void => {
      lastCheck = Date.now()
      autoUpdater.checkForUpdates().catch((e) => log.error('[updater] check failed', e))
    }
    const maybeCheck = (): void => {
      if (Date.now() - lastCheck > 3 * 60 * 1000) runCheck() // throttle: 3 min min gap
    }
    startTimer = setTimeout(runCheck, 4000)
    pollTimer = setInterval(runCheck, 10 * 60 * 1000) // every 10 min
    app.on('browser-window-focus', maybeCheck)
    focusHandler = maybeCheck
  }

  ipcMain.handle(UP.getState, () => state)
  ipcMain.handle(UP.check, async () => {
    if (!app.isPackaged) {
      set({ status: 'dev' })
      return state
    }
    try {
      await autoUpdater.checkForUpdates()
    } catch (e) {
      set({ status: 'error', error: (e as Error).message })
    }
    return state
  })
  ipcMain.handle(UP.install, () => {
    if (app.isPackaged && state.status === 'downloaded') {
      // install on quit = true already; this quits now and installs the delta
      autoUpdater.quitAndInstall()
    }
  })
  ipcMain.handle(UP.openLogs, async () => {
    if (logFile) await shell.showItemInFolder(logFile)
  })

  return () => {
    if (startTimer) clearTimeout(startTimer)
    if (pollTimer) clearInterval(pollTimer)
    if (focusHandler) app.removeListener('browser-window-focus', focusHandler)
    autoUpdater.removeAllListeners()
    ipcMain.removeHandler(UP.getState)
    ipcMain.removeHandler(UP.check)
    ipcMain.removeHandler(UP.install)
    ipcMain.removeHandler(UP.openLogs)
  }
}
