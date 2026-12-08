import os from 'node:os'
import path from 'node:path'
import { app, BrowserWindow, Notification } from 'electron'
import { systemTimeZone } from '@tracker-shared/time'
import { runDiagnostics } from './diagnostics'
import { registerIpc } from './ipc'
import { LabService } from './labService'
import { ReminderScheduler } from './scheduler'
import { validateShortcutPath } from './security'
import { AppStateService } from './state'

/**
 * Boots the Quest Tracker module inside the suite's main process: its own JSON
 * stores (under the suite's userData), reminder scheduler and IPC surface.
 * Appearance and the window are owned by the suite, so there is no tray here.
 */
export function setupTracker(getWindow: () => BrowserWindow | null, devUrl: string | undefined): () => void {
  const userData = app.getPath('userData')
  const language = app.getLocale().toLowerCase().startsWith('fr') ? 'fr' : 'en'

  const send = (channel: string, payload: unknown): void => getWindow()?.webContents.send(channel, payload)

  const notify = (title: string, body: string): boolean => {
    if (!Notification.isSupported()) return false
    const n = new Notification({ title, body, silent: false })
    n.on('click', () => {
      const win = getWindow()
      if (win) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
        win.webContents.send('nav:goto', 'notifications')
      }
    })
    n.show()
    return true
  }

  const svc = new AppStateService(
    path.join(userData, 'tracker', 'state.json'),
    (p) => validateShortcutPath(p),
    language
  )
  const lab = new LabService(path.join(userData, 'tracker', 'lab-state.json'), notify)
  const scheduler = new ReminderScheduler(svc, notify)

  let tickQueued = false
  svc.onChange((state) => {
    send('state:changed', state)
    if (!tickQueued) {
      tickQueued = true
      setTimeout(() => {
        tickQueued = false
        scheduler.tick()
      }, 250)
    }
  })
  lab.onChange((state) => send('lab:changed', state))

  const diagnostics = () =>
    runDiagnostics({
      version: app.getVersion(),
      dataDir: path.join(userData, 'tracker'),
      notificationsSupported: Notification.isSupported(),
      notificationsEnabledInSettings: svc.get().settings.notifications.enabled,
      scheduler: {
        running: scheduler.running,
        lastTick: scheduler.lastTick,
        lastError: scheduler.lastError,
        deferredByQuietHours: scheduler.deferredByQuietHours
      },
      storeWarnings: [svc.store.loadWarning, lab.store.loadWarning].filter((w): w is string => !!w),
      localAppData: process.env['LOCALAPPDATA'],
      platform: process.platform,
      language: svc.get().settings.language
    })

  registerIpc({
    svc,
    lab,
    scheduler,
    notify,
    getWindow,
    devUrl,
    homeDir: os.homedir(),
    diagnostics,
    meta: () => ({
      version: app.getVersion(),
      platform: process.platform,
      timeZone: systemTimeZone(),
      storageWarning: svc.store.loadWarning
    })
  })

  scheduler.start()
  return () => scheduler.stop()
}
