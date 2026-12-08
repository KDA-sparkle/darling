import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, Notification, protocol, type WebFrameMain } from 'electron'
import type { AppSnapshot } from '@activity-shared/ipc'
import type { AppInfo } from '@activity-shared/status'
import { DiscordService } from './integration/discordService'
import { registerIpcHandlers } from './ipcHandlers'
import { AppState } from './services/appState'
import { AssetStore, MIME, sniffImageType } from './services/assets'

const APP_SCHEME = 'app'

/** Must run before app `ready` (privileged custom scheme for served assets). */
export function registerActivitySchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } }
  ])
}

/**
 * Boots the Activity Manager module inside the suite's main process: its JSON
 * stores + imported-asset store (under the suite userData), the Discord local
 * RPC service, the `app://asset/<id>` image handler and its namespaced IPC
 * (every channel is registered as `dam:<channel>` to avoid collisions).
 */
export function setupActivity(getWindow: () => BrowserWindow | null, devUrl: string | undefined): () => void {
  const dataDir = join(app.getPath('userData'), 'activity')
  const state = new AppState(dataDir)
  state.load()
  void state.updateSettings({ launchCount: state.settings.launchCount + 1 })

  const assets = new AssetStore(dataDir)
  void assets.collectGarbage(state.referencedAssets())

  const notify = (title: string, body: string): void => {
    if (Notification.isSupported()) new Notification({ title, body }).show()
  }
  const discord = new DiscordService(state, { notify })

  const info = (): AppInfo => ({
    name: 'Discord Suite',
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    dataPath: dataDir,
    loginItemSupported: app.isPackaged && process.platform === 'win32'
  })

  const snapshot = (): AppSnapshot => {
    const win = getWindow()
    return {
      settings: state.settings,
      profiles: state.profiles,
      catalog: state.catalog,
      presets: state.presets,
      discord: discord.status,
      simulation: state.simulation,
      storage: [...state.storage.values()],
      events: state.events.slice(0, 100),
      info: info(),
      window: { maximized: !!win && !win.isDestroyed() && win.isMaximized() }
    }
  }

  let pushTimer: NodeJS.Timeout | null = null
  const push = (): void => {
    if (pushTimer) return
    pushTimer = setTimeout(() => {
      pushTimer = null
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send('activity:state', snapshot())
    }, 25)
  }
  state.on('changed', push)
  discord.on('changed', push)
  state.on('settings', (next: typeof state.settings, prev: typeof state.settings) => {
    if (next.discordClientId !== prev.discordClientId) discord.onClientIdChanged()
  })

  // Only our own window's top frame, showing the suite renderer, may call IPC.
  const isTrustedUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw)
      if (devUrl) return u.origin === new URL(devUrl).origin
      return u.protocol === 'file:' && u.pathname.endsWith('/renderer/index.html')
    } catch {
      return false
    }
  }
  const isTrustedFrame = (frame: WebFrameMain | null): boolean => {
    const win = getWindow()
    const main = win && !win.isDestroyed() ? win.webContents.mainFrame : null
    return !!frame && !!main && frame.processId === main.processId && frame.routingId === main.routingId && isTrustedUrl(frame.url)
  }

  // app://asset/<sha256>.<ext> → an image the user imported, served by id only.
  const notFound = (): Response => new Response('Not found', { status: 404 })
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'asset') return notFound()
    const path = assets.resolve(decodeURIComponent(url.pathname.slice(1)))
    if (!path) return notFound()
    const data = await readFile(path)
    const type = sniffImageType(data)
    if (!type) return notFound()
    return new Response(data, {
      headers: { 'content-type': MIME[type], 'x-content-type-options': 'nosniff', 'cache-control': 'max-age=31536000, immutable' }
    })
  })

  registerIpcHandlers({
    state,
    discord,
    assets,
    info,
    snapshot,
    isTrustedFrame,
    getWindow,
    deleteAllData: async () => {
      discord.disconnect()
      await state.resetAll()
      await assets.collectGarbage(new Set())
    }
  })

  void discord.refresh()
  if (state.settings.discordAutoConnect && state.settings.discordClientId) void discord.connect()

  return () => discord.dispose()
}
