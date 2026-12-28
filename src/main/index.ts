import { app, BrowserWindow, shell, type Event as ElectronEvent } from 'electron'
import { join } from 'node:path'
import appIcon from '../../resources/icon.png?asset'
import { IPC } from '@shared/ipc'
import { setupLogging, logStep, guard, log } from './logging'
import { registerIpc } from './ipc'
import { readSettings, writeSettings } from './store'
import { readWinState, boundsVisible, trackWindow } from './windowState'
import { secretIconPath, applySecretShortcuts } from './secretIcon'
import type { SecretSkin } from '@shared/settings'
import { SECRET_ROLL } from '@shared/secret'
import { hideOnClose, setupDesktop, showMainWindow, startsHidden, removeTray } from './desktop'
import { setupNotifications } from './modules/notifications'
import { APP_ID } from '@shared/notify'
import { setupTracker } from './modules/tracker'
import { registerActivitySchemes, setupActivity } from './modules/activity'
import { setupFakeGames } from './modules/fakegames'
import { setupQuestFarm } from './modules/questfarm'
import { setupAutoBump } from './modules/autobump'
import { setupBadges } from './modules/badges'
import { setupTwitch } from './modules/twitch'
import { setupDbSearch } from './modules/dbsearch'
import { setupGreeter } from './modules/greeter'
import { setupTtsBot } from './modules/ttsbot'
import { setupServerMod } from './modules/servermod'
import { setupLink } from './modules/link'
import { setupChecker } from './modules/checker'
import { setupOnliner } from './modules/onliner'
import { setupQuickMsg } from './modules/quickmsg'
import { setupEmbed } from './modules/embed'
import { setupProfiles } from './modules/profiles'
import { setupThemes } from './modules/themes'
import { setupArchive } from './modules/archive'
import { setupServerStudio } from './modules/serverstudio'
import { setupTickets } from './modules/tickets'
import { setupStats } from './modules/stats'
import { setupServerMgr } from './modules/servermgr'
import { setupWebhookStudio } from './modules/webhookstudio'
import { setupScheduler } from './modules/scheduler'
import { setupFriendMgr } from './modules/friendmgr'
import { setupBackup, warnRecovery } from './modules/backup'
import { setupRichPresence } from './modules/richpresence'
import { setupDynValues } from './modules/dynvalues'
import { setupLyrics } from './modules/lyrics'
import { setupVoiceManager } from './modules/voicemanager'
import { setupWelcome } from './modules/welcome'
import { setupAfk } from './modules/afk'
import { setupGifFavTransfer } from './modules/giffavtransfer'
import { setupAutoFriend } from './modules/autofriend'
import { setupDmCloser } from './modules/dmcloser'
import { setupFakePings } from './modules/fakepings'
import { setupCleaner } from './modules/cleaner'
import { setupAutoReact } from './modules/autoreact'
import { setupBotChecker } from './modules/botchecker'
import { setupAutoMsg } from './modules/automsg'
import { setupCheckVc } from './modules/checkvc'
import { setupCryptoTx } from './modules/cryptotx'
import { setupDmLogger } from './modules/dmlogger'
import { setupEmojiCopier } from './modules/emojicopier'
import { setupGhostPing } from './modules/ghostping'
import { setupGifForward } from './modules/gifforward'
import { setupGuildTag } from './modules/guildtag'
import { setupUserSearch } from './modules/usersearch'
import { setupGetProfile } from './modules/getprofile'
import { setupInviteLookup } from './modules/invitelookup'
import { setupNetStatus } from './modules/netstatus'
import { setupPayments } from './modules/payments'
import { setupScamDetector } from './modules/scamdetector'
import { setupStatusTracker } from './modules/statustracker'
import { setupProfileTracker } from './modules/profiletracker'
import { setupMsgLogger } from './modules/msglogger'
import { setupSpeedtest } from './modules/speedtest'
import { setupHoneypot } from './modules/honeypot'
import { setupTransferBans } from './modules/transferbans'
import { setupUserActivity } from './modules/useractivity'
import { setupServerActivity } from './modules/serveractivity'
import { setupServerAnalytics } from './modules/serveranalytics'
import { setupReactLogger } from './modules/reactlogger'
import { setupSelfbot } from './modules/selfbot'
import { hub } from './selfbot/hub'
import { setupBotHub } from './modules/bothub'
import { botHub } from './bots/hub'
import { setupTimedStatus } from './modules/timedstatus'
import { setupTypingSim } from './modules/typingsim'
import { setupRandomNick } from './modules/randomnick'
import { setupAutoDelete } from './modules/autodelete'
import { setupPingRead } from './modules/pingread'
import { setupAutoResponder } from './modules/autoresponder'
import { setupDmPurge } from './modules/dmpurge'
import { setupPrivacySweep } from './modules/privacysweep'
import { setupTicketReply } from './modules/ticketreply'
import { setupSessionGuard } from './modules/sessionguard'
import { setupValorant } from './modules/valorant'
import { setupSteamKey } from './modules/steamkey'
import { setupUwuFarm } from './modules/uwufarm'
import { setupGuildClone } from './modules/guildclone'
import { setupDump } from './modules/dump'
import { setupIdCollector } from './modules/idcollector'
import { setupGiveaway } from './modules/giveaway'
import { setupCmdRunner } from './modules/cmdrunner'
import { setupCmdLib } from './modules/cmdlib'
import { setupMsgWiper } from './modules/msgwiper'
import { setupUpdater } from './updater'
import { setupSystem } from './system'
import { setupIdentity } from './modules/identity'
import { setupTokenLogin } from './token-login'
import { setIdentityCacheDir } from './discord/clientIdentity'
import { recoverImport } from "./modules/backup/restore";

let stopNotifications: (() => void) | null = null
let stopTracker: (() => void) | null = null
let stopActivity: (() => void) | null = null
let stopFakeGames: (() => void) | null = null
let stopQuestFarm: (() => void) | null = null
let stopAutoBump: (() => void) | null = null
let stopBadges: (() => void) | null = null
let stopTwitch: (() => void) | null = null
let stopDbSearch: (() => void) | null = null
let stopGreeter: (() => void) | null = null
let stopTtsBot: (() => void) | null = null
let stopServerMod: (() => void) | null = null
let stopLink: (() => void) | null = null
let stopChecker: (() => void) | null = null
let stopOnliner: (() => void) | null = null
let stopQuickMsg: (() => void) | null = null
let stopEmbed: (() => void) | null = null
let stopProfiles: (() => void) | null = null
let stopThemes: (() => void) | null = null
let stopArchive: (() => void) | null = null
let stopServerStudio: (() => void) | null = null
let stopTickets: (() => void) | null = null
let stopStats: (() => void) | null = null
let stopServerMgr: (() => void) | null = null
let stopWebhookStudio: (() => void) | null = null
let stopScheduler: (() => void) | null = null
let stopFriendMgr: (() => void) | null = null
let stopBackup: (() => void) | null = null
let stopRichPresence: (() => void) | null = null
let stopDynValues: (() => void) | null = null
let stopLyrics: (() => void) | null = null
let stopVoiceManager: (() => void) | null = null
let stopWelcome: (() => void) | null = null
let stopAfk: (() => void) | null = null
let stopGifFavTransfer: (() => void) | null = null
let stopAutoFriend: (() => void) | null = null
let stopDmCloser: (() => void) | null = null
let stopFakePings: (() => void) | null = null
let stopCleaner: (() => void) | null = null
let stopAutoReact: (() => void) | null = null
let stopBotChecker: (() => void) | null = null
let stopAutoMsg: (() => void) | null = null
let stopCheckVc: (() => void) | null = null
let stopCryptoTx: (() => void) | null = null
let stopDmLogger: (() => void) | null = null
let stopEmojiCopier: (() => void) | null = null
let stopGhostPing: (() => void) | null = null
let stopGifForward: (() => void) | null = null
let stopGuildTag: (() => void) | null = null
let stopUserSearch: (() => void) | null = null
let stopGetProfile: (() => void) | null = null
let stopInviteLookup: (() => void) | null = null
let stopNetStatus: (() => void) | null = null
let stopPayments: (() => void) | null = null
let stopScamDetector: (() => void) | null = null
let stopStatusTracker: (() => void) | null = null
let stopProfileTracker: (() => void) | null = null
let stopMsgLogger: (() => void) | null = null
let stopSpeedtest: (() => void) | null = null
let stopHoneypot: (() => void) | null = null
let stopTransferBans: (() => void) | null = null
let stopUserActivity: (() => void) | null = null
let stopServerActivity: (() => void) | null = null
let stopServerAnalytics: (() => void) | null = null
let stopReactLogger: (() => void) | null = null
let stopSelfbot: (() => void) | null = null
let stopBotHub: (() => void) | null = null
let stopTimedStatus: (() => void) | null = null
let stopTypingSim: (() => void) | null = null
let stopRandomNick: (() => void) | null = null
let stopAutoDelete: (() => void) | null = null
let stopPingRead: (() => void) | null = null
let stopAutoResponder: (() => void) | null = null
let stopDmPurge: (() => void) | null = null
let stopPrivacySweep: (() => void) | null = null
let stopTicketReply: (() => void) | null = null
let stopSessionGuard: (() => void) | null = null
let stopValorant: (() => void) | null = null
let stopSteamKey: (() => void) | null = null
let stopUwuFarm: (() => void) | null = null
let stopGuildClone: (() => void) | null = null
let stopDump: (() => void) | null = null
let stopIdCollector: (() => void) | null = null
let stopGiveaway: (() => void) | null = null
let stopCmdRunner: (() => void) | null = null
let stopCmdLib: (() => void) | null = null
let stopMsgWiper: (() => void) | null = null
let stopUpdater: (() => void) | null = null
let stopSystem: (() => void) | null = null
let stopIdentity: (() => void) | null = null
let stopTokenLogin: (() => void) | null = null

// Logging must come first so even an early failure is captured.
setupLogging()

// Windows shows a toast only for the id its shortcut carries, and groups the
// taskbar button with that shortcut. In dev there is none: Electron's advice is
// the executable path.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath)

// Privileged custom schemes must be declared before the app is ready.
registerActivitySchemes()

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  const settings = readSettings()
  // Ultra-rare easter egg: one roll per launch per tier (1-in-500k and
  // 1-in-a-billion, independent). A tier is kept forever once it lands, and the
  // "it just dropped" moment auto-shows its skin; the user can switch later.
  const launchPatch: { launchCount: number; secret500k?: boolean; secretIcon?: boolean; secretSkin?: SecretSkin } = {
    launchCount: settings.launchCount + 1
  }
  if (!settings.secret500k && Math.random() < SECRET_ROLL.s500k) {
    launchPatch.secret500k = true
    if (settings.secretSkin === 'none') launchPatch.secretSkin = 's500k'
  }
  if (!settings.secretIcon && Math.random() < SECRET_ROLL.s1b) {
    launchPatch.secretIcon = true
    launchPatch.secretSkin = 's1b' // the rarest tier takes precedence on drop
  }
  writeSettings(launchPatch)
  const skin: SecretSkin = launchPatch.secretSkin ?? settings.secretSkin
  const skinIco = skin === 's1b' ? secretIconPath('secret.ico') : skin === 's500k' ? secretIconPath('secret500k.ico') : null
  const windowIcon = skinIco || appIcon

  // Reopen where the user left the window (incl. which monitor), unless the
  // saved spot no longer lands on a connected display.
  const winState = readWinState()
  const useBounds = winState.bounds && boundsVisible(winState.bounds) ? winState.bounds : null

  mainWindow = new BrowserWindow({
    width: useBounds?.width ?? 1200,
    height: useBounds?.height ?? 800,
    x: useBounds?.x,
    y: useBounds?.y,
    minWidth: 940,
    minHeight: 620,
    show: false,
    frame: false,
    icon: windowIcon,
    backgroundColor: '#0b0a0f',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The preload uses no Node built-ins (only ipcRenderer + contextBridge),
      // so the renderer can run fully sandboxed at OS level.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  })

  // Once destroyed (closed with the cross), modules get null instead of a window
  // that throws: some still report while they shut down.
  const created = mainWindow
  created.on('closed', () => {
    if (mainWindow === created) mainWindow = null
  })

  if (winState.maximized) mainWindow.maximize()
  trackWindow(mainWindow)

  // A secret skin is shown: point the Windows shortcuts (desktop, start menu,
  // pinned taskbar) at its icon too. Best-effort, runs once per launch.
  if (skinIco) applySecretShortcuts(skinIco)

  mainWindow.on('ready-to-show', () => {
    logStep('window ready-to-show')
    if (!startsHidden()) mainWindow?.show()
  })
  hideOnClose(mainWindow)

  // Surface renderer failures that otherwise leave the log empty.
  const wc = mainWindow.webContents
  wc.on('render-process-gone', (_e, details) =>
    log.error(`[crash] renderer gone reason=${details.reason} exitCode=${details.exitCode}`)
  )
  wc.on('did-fail-load', (_e, code, desc, url) =>
    log.error(`[renderer] did-fail-load ${code} ${desc} url=${url}`)
  )
  wc.on('preload-error', (_e, path, error) => log.error(`[preload] error in ${path}`, error))
  wc.on('unresponsive', () => log.warn('[renderer] unresponsive'))
  wc.on('responsive', () => log.info('[renderer] responsive again'))

  const notifyMax = (v: boolean): void => mainWindow?.webContents.send(IPC.winMaximizedChanged, v)
  mainWindow.on('maximize', () => notifyMax(true))
  mainWindow.on('unmaximize', () => notifyMax(false))

  // External links open in the default browser, never inside the app shell.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Keep the shell pinned to the app itself: never let the renderer navigate the
  // main window away (a stray link, or an injection, must not replace the UI).
  // A real link is handled above and opens in the browser; anything else is
  // blocked outright.
  const pinnedNav = (e: ElectronEvent, url: string): void => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    const ok = dev ? url.startsWith(dev) : url.startsWith('file://')
    if (!ok) {
      e.preventDefault()
      if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url)
    }
  }
  wc.on('will-navigate', pinnedNav)
  wc.on('will-redirect', pinnedNav)

  // NB: the renderer already ships a Content-Security-Policy via a <meta> tag in
  // index.html (script-src 'self', object-src 'none', a tight connect-src since
  // all network calls run in the main process...). We deliberately do not add a
  // second header-level CSP here: it intersects with the meta one and would, for
  // example, block the Google Fonts stylesheet the themes load.

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    logStep(`loading renderer (dev) ${devUrl}`)
    mainWindow.loadURL(devUrl)
  } else {
    logStep('loading renderer (file)')
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', showMainWindow)
  // a restore cut short is undone before anything reads the files
  const recovery = guard('backup-recover', () => recoverImport(app.getPath('userData')))

  app.whenReady().then(() => {
    logStep('app ready')
    setIdentityCacheDir(app.getPath('userData'))
    guard('ipc', () => registerIpc())
    if (recovery) void warnRecovery(recovery)
    const rendererUrl = process.env['ELECTRON_RENDERER_URL']
    stopNotifications = guard('notifications', () => setupNotifications(() => mainWindow))
    stopTracker = guard('tracker', () => setupTracker(() => mainWindow, rendererUrl))
    stopActivity = guard('activity', () => setupActivity(() => mainWindow, rendererUrl))
    stopFakeGames = guard('fakegames', () => setupFakeGames(() => mainWindow))
    stopQuestFarm = guard('questfarm', () => setupQuestFarm(() => mainWindow))
    stopAutoBump = guard('autobump', () => setupAutoBump(() => mainWindow))
    stopBadges = guard('badges', () => setupBadges(() => mainWindow))
    stopTwitch = guard('twitch', () => setupTwitch(() => mainWindow))
    stopDbSearch = guard('dbsearch', () => setupDbSearch(() => mainWindow))
    stopGreeter = guard('greeter', () => setupGreeter(() => mainWindow))
    stopServerMod = guard('servermod', () => setupServerMod(() => mainWindow))
    stopTtsBot = guard('ttsbot', () => setupTtsBot(() => mainWindow))
    stopLink = guard('link', () => setupLink(() => mainWindow))
    stopChecker = guard('checker', () => setupChecker(() => mainWindow))
    stopOnliner = guard('onliner', () => setupOnliner(() => mainWindow))
    stopQuickMsg = guard('quickmsg', () => setupQuickMsg(() => mainWindow))
    stopEmbed = guard('embed', () => setupEmbed(() => mainWindow))
    stopProfiles = guard('profiles', () => setupProfiles(() => mainWindow))
    stopThemes = guard('themes', () => setupThemes(() => mainWindow))
    stopArchive = guard('archive', () => setupArchive(() => mainWindow))
    stopServerStudio = guard('serverstudio', () => setupServerStudio(() => mainWindow))
    stopTickets = guard('tickets', () => setupTickets(() => mainWindow))
    stopStats = guard('stats', () => setupStats(() => mainWindow))
    stopServerMgr = guard('servermgr', () => setupServerMgr(() => mainWindow))
    stopWebhookStudio = guard('webhookstudio', () => setupWebhookStudio(() => mainWindow))
    stopScheduler = guard('scheduler', () => setupScheduler(() => mainWindow))
    stopFriendMgr = guard('friendmgr', () => setupFriendMgr(() => mainWindow))
    stopBackup = guard('backup', () => setupBackup(() => mainWindow, removeTray))
    stopDynValues = guard('dynvalues', () => setupDynValues(() => mainWindow))
    stopLyrics = guard('lyrics', () => setupLyrics(() => mainWindow))
    stopRichPresence = guard('richpresence', () => setupRichPresence(() => mainWindow))
    stopVoiceManager = guard('voicemanager', () => setupVoiceManager(() => mainWindow))
    stopWelcome = guard('welcome', () => setupWelcome(() => mainWindow))
    stopAfk = guard('afk', () => setupAfk(() => mainWindow))
    stopGifFavTransfer = guard('giffavtransfer', () => setupGifFavTransfer(() => mainWindow))
    stopAutoFriend = guard('autofriend', () => setupAutoFriend(() => mainWindow))
    stopDmCloser = guard('dmcloser', () => setupDmCloser(() => mainWindow))
    stopFakePings = guard('fakepings', () => setupFakePings(() => mainWindow))
    stopCleaner = guard('cleaner', () => setupCleaner(() => mainWindow))
    stopAutoReact = guard('autoreact', () => setupAutoReact(() => mainWindow))
    stopBotChecker = guard('botchecker', () => setupBotChecker(() => mainWindow))
    stopAutoMsg = guard('automsg', () => setupAutoMsg(() => mainWindow))
    stopCheckVc = guard('checkvc', () => setupCheckVc(() => mainWindow))
    stopCryptoTx = guard('cryptotx', () => setupCryptoTx(() => mainWindow))
    stopDmLogger = guard('dmlogger', () => setupDmLogger(() => mainWindow))
    stopEmojiCopier = guard('emojicopier', () => setupEmojiCopier(() => mainWindow))
    stopGhostPing = guard('ghostping', () => setupGhostPing(() => mainWindow))
    stopGifForward = guard('gifforward', () => setupGifForward(() => mainWindow))
    stopGuildTag = guard('guildtag', () => setupGuildTag(() => mainWindow))
    stopUserSearch = guard('usersearch', () => setupUserSearch(() => mainWindow))
    stopGetProfile = guard('getprofile', () => setupGetProfile(() => mainWindow))
    stopInviteLookup = guard('invitelookup', () => setupInviteLookup(() => mainWindow))
    stopNetStatus = guard('netstatus', () => setupNetStatus(() => mainWindow))
    stopPayments = guard('payments', () => setupPayments(() => mainWindow))
    stopScamDetector = guard('scamdetector', () => setupScamDetector(() => mainWindow))
    stopStatusTracker = guard('statustracker', () => setupStatusTracker(() => mainWindow))
    stopProfileTracker = guard('profiletracker', () => setupProfileTracker(() => mainWindow))
    stopMsgLogger = guard('msglogger', () => setupMsgLogger(() => mainWindow))
    stopSpeedtest = guard('speedtest', () => setupSpeedtest(() => mainWindow))
    stopHoneypot = guard('honeypot', () => setupHoneypot(() => mainWindow))
    stopTransferBans = guard('transferbans', () => setupTransferBans(() => mainWindow))
    stopUserActivity = guard('useractivity', () => setupUserActivity(() => mainWindow))
    stopServerActivity = guard('serveractivity', () => setupServerActivity(() => mainWindow))
    stopServerAnalytics = guard('serveranalytics', () => setupServerAnalytics(() => mainWindow))
    stopReactLogger = guard('reactlogger', () => setupReactLogger(() => mainWindow))
    stopSelfbot = guard('selfbot', () => setupSelfbot(() => mainWindow))
    stopBotHub = guard('bothub', () => setupBotHub(() => mainWindow))
    stopTimedStatus = guard('timedstatus', () => setupTimedStatus(() => mainWindow))
    stopTypingSim = guard('typingsim', () => setupTypingSim(() => mainWindow))
    stopRandomNick = guard('randomnick', () => setupRandomNick(() => mainWindow))
    stopAutoDelete = guard('autodelete', () => setupAutoDelete(() => mainWindow))
    stopPingRead = guard('pingread', () => setupPingRead(() => mainWindow))
    stopAutoResponder = guard('autoresponder', () => setupAutoResponder(() => mainWindow))
    stopDmPurge = guard('dmpurge', () => setupDmPurge(() => mainWindow))
    stopPrivacySweep = guard('privacysweep', () => setupPrivacySweep(() => mainWindow))
    stopTicketReply = guard('ticketreply', () => setupTicketReply(() => mainWindow))
    stopSessionGuard = guard('sessionguard', () => setupSessionGuard(() => mainWindow))
    stopValorant = guard('valorant', () => setupValorant())
    stopSteamKey = guard('steamkey', () => setupSteamKey(() => mainWindow))
    stopUwuFarm = guard('uwufarm', () => setupUwuFarm(() => mainWindow))
    stopGuildClone = guard('guildclone', () => setupGuildClone(() => mainWindow))
    stopDump = guard('dump', () => setupDump(() => mainWindow))
    stopIdCollector = guard('idcollector', () => setupIdCollector(() => mainWindow))
    stopGiveaway = guard('giveaway', () => setupGiveaway(() => mainWindow))
    stopCmdRunner = guard('cmdrunner', () => setupCmdRunner(() => mainWindow))
    stopCmdLib = guard('cmdlib', () => setupCmdLib(() => mainWindow))
    stopMsgWiper = guard('msgwiper', () => setupMsgWiper(() => mainWindow))
    stopUpdater = guard('updater', () => setupUpdater(() => mainWindow))
    stopSystem = guard('system', () => setupSystem())
    stopIdentity = guard('identity', () => setupIdentity(() => mainWindow))
    stopTokenLogin = guard('tokenlogin', () => setupTokenLogin(() => mainWindow))
    guard('desktop', () =>
      setupDesktop(
        () => mainWindow,
        () => {
          createWindow()
          mainWindow?.once('ready-to-show', () => mainWindow?.show())
        }
      )
    )
    logStep('modules ready, creating window')
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    logStep('before-quit')
    stopTracker?.()
    stopActivity?.()
    stopFakeGames?.()
    stopQuestFarm?.()
    stopAutoBump?.()
    stopBadges?.()
    stopTwitch?.()
    stopDbSearch?.()
    stopGreeter?.()
    stopServerMod?.()
    stopTtsBot?.()
    stopLink?.()
    stopChecker?.()
    stopOnliner?.()
    stopQuickMsg?.()
    stopEmbed?.()
    stopProfiles?.()
    stopThemes?.()
    stopArchive?.()
    stopServerStudio?.()
    stopTickets?.()
    stopStats?.()
    stopServerMgr?.()
    stopWebhookStudio?.()
    stopScheduler?.()
    stopFriendMgr?.()
    stopBackup?.()
    stopRichPresence?.()
    stopDynValues?.()
    stopLyrics?.()
    stopVoiceManager?.()
    stopWelcome?.()
    stopAfk?.()
    stopGifFavTransfer?.()
    stopAutoFriend?.()
    stopDmCloser?.()
    stopFakePings?.()
    stopCleaner?.()
    stopAutoReact?.()
    stopBotChecker?.()
    stopAutoMsg?.()
    stopCheckVc?.()
    stopCryptoTx?.()
    stopDmLogger?.()
    stopEmojiCopier?.()
    stopGhostPing?.()
    stopGifForward?.()
    stopGuildTag?.()
    stopUserSearch?.()
    stopGetProfile?.()
    stopInviteLookup?.()
    stopNetStatus?.()
    stopPayments?.()
    stopScamDetector?.()
    stopStatusTracker?.()
    stopProfileTracker?.()
    stopMsgLogger?.()
    stopSpeedtest?.()
    stopHoneypot?.()
    stopTransferBans?.()
    stopUserActivity?.()
    stopServerActivity?.()
    stopServerAnalytics?.()
    stopReactLogger?.()
    stopSelfbot?.()
    stopBotHub?.()
    stopTimedStatus?.()
    stopTypingSim?.()
    stopRandomNick?.()
    stopAutoDelete?.()
    stopPingRead?.()
    stopAutoResponder?.()
    stopDmPurge?.()
    stopPrivacySweep?.()
    stopTicketReply?.()
    stopSessionGuard?.()
    stopValorant?.()
    stopSteamKey?.()
    stopUwuFarm?.()
    stopGuildClone?.()
    stopDump?.()
    stopIdCollector?.()
    stopGiveaway?.()
    stopCmdRunner?.()
    stopCmdLib?.()
    stopMsgWiper?.()
    stopUpdater?.()
    stopSystem?.()
    stopIdentity?.()
    stopTokenLogin?.()
    stopNotifications?.()
    try {
      hub.disconnectAll()
    } catch {
      /* noop */
    }
    try {
      botHub.disconnectAll()
    } catch {
      /* noop */
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}