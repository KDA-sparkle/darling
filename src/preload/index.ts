import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type SuiteApi } from '@shared/ipc'
import { TOKEN } from '@shared/token'
import { FG, type FakeGamesApi, type FakeGamesState } from '@shared/fakegames'
import { QF2, type QuestFarmApi, type QfEvent } from '@shared/questfarm'
import { AB, type AutoBumpApi, type AbLog, type AbState, type AbTask } from '@shared/autobump'
import { BG, type BadgesApi, type BgState } from '@shared/badges'
import { TW, type TwApi, type TwState } from '@shared/twitch'
import { DS, type DsApi, type DsProgress } from '@shared/dbsearch'
import { GR, type GrApi, type GrState } from '@shared/greeter'
import { TTS, type TtsApi, type TtsState } from '@shared/ttsbot'
import { TTS_LOCAL, type TtsLocalApi, type TtsLocalState } from '@shared/ttsLocal'
import { SVM, type ServerModApi, type SvmState } from '@shared/servermod'
import { LINK, type LinkApi, type LinkUiState } from '@shared/link'
import { CK, type CkApi, type CkState } from '@shared/checker'
import { ON, type OnApi, type OnState } from '@shared/onliner'
import { QM, type QmApi, type QmState } from '@shared/quickmsg'
import { ES, type EsApi, type EmbedTemplate } from '@shared/embed'
import { WS, type WsApi, type WsProfile } from '@shared/profiles'
import { TH, type ThApi, type ThState } from '@shared/themes'
import { MA, type MaApi } from '@shared/archive'
import { SK, type SkApi, type SkState } from '@shared/serverkit'
import { TK, type TkApi, type TkState } from '@shared/tickets'
import { STATS, type StatsApi, type StatAccount } from '@shared/stats'
import { SM, type SmApi, type SmState } from '@shared/servermgr'
import { WH, type WhApi, type WhState } from '@shared/webhookstudio'
import { SCH, type SchApi, type SchedState } from '@shared/scheduler'
import { NC, type NotifApi, type NotifItem } from '@shared/notify'
import { FR, type FrApi, type FrState } from '@shared/friendmgr'
import { BK, type BkApi } from '@shared/backup'
import { PR, type PrApi, type PrState } from '@shared/richpresence'
import { DV, type DvApi, type DvState } from '@shared/dynvalues'
import { LY, type LyApi, type LyState } from '@shared/lyrics'
import { VM, type VmApi, type VmState } from '@shared/voicemanager'
import { WG, type WgApi, type WgState } from '@shared/welcome'
import { AFK, type AfkApi, type AfkState } from '@shared/afk'
import { GFT, type GftApi, type GftState } from '@shared/giffavtransfer'
import { AF, type AfApi, type AfState } from '@shared/autofriend'
import { DC, type DcApi, type DcState } from '@shared/dmcloser'
import { FP, type FpApi, type FpState } from '@shared/fakepings'
import { CL, type ClApi, type ClState } from '@shared/cleaner'
import { AR, type ArApi, type ArState } from '@shared/autoreact'
import { BC, type BcApi, type BcState } from '@shared/botchecker'
import { AM, type AmApi, type AmState } from '@shared/automsg'
import { CV, type CvApi, type CvState } from '@shared/checkvc'
import { CX, type CxApi, type CxState } from '@shared/cryptotx'
import { DL, type DlApi, type DlState } from '@shared/dmlogger'
import { EC, type EcApi, type EcState } from '@shared/emojicopier'
import { GP, type GpApi, type GpState } from '@shared/ghostping'
import { GF, type GfApi, type GfState } from '@shared/gifforward'
import { GT, type GtApi, type GtState } from '@shared/guildtag'
import { US, type UsApi, type UsState } from '@shared/usersearch'
import { PF, type PfApi, type PfState } from '@shared/getprofile'
import { IL, type IlApi, type IlState } from '@shared/invitelookup'
import { NS, type NsApi, type NsState } from '@shared/netstatus'
import { PAY, type PayApi, type PayState } from '@shared/payments'
import { SD, type SdApi, type SdState } from '@shared/scamdetector'
import { ST, type StApi, type StState } from '@shared/statustracker'
import { PT, type PtApi, type PtState } from '@shared/profiletracker'
import { ML, type MlApi, type MlState } from '@shared/msglogger'
import { SPD, type SpdApi, type SpdState } from '@shared/speedtest'
import { HP, type HpApi, type HpState } from '@shared/honeypot'
import { TB, type TbApi, type TbState } from '@shared/transferbans'
import { UAT, type UatApi, type UatState } from '@shared/useractivity'
import { SAV, type SavApi, type SavState } from '@shared/serveractivity'
import { SAN, type SanApi, type SanState } from '@shared/serveranalytics'
import { RL, type RlApi, type RlState } from '@shared/reactlogger'
import { SB, type SbApi, type SbState } from '@shared/selfbot'
import { BH, type BhApi, type BhState } from '@shared/bots'
import { TST, type TstApi, type TstState } from '@shared/timedstatus'
import { TYP, type TypApi, type TypState } from '@shared/typingsim'
import { RN, type RnApi, type RnState } from '@shared/randomnick'
import { AD, type AdApi, type AdState } from '@shared/autodelete'
import { PA, type PaApi, type PaState } from '@shared/pingread'
import { ARP, type ArpApi, type ArpState } from '@shared/autoresponder'
import { DP, type DpApi, type DpState } from '@shared/dmpurge'
import { PS, type PsApi, type PsState } from '@shared/privacysweep'
import { TR, type TrApi, type TrState } from '@shared/ticketreply'
import { SG, type SgApi, type SgState } from '@shared/sessionguard'
import { VL, type VlApi } from '@shared/valorant'
import { SKR, type SkrApi, type SkrState } from '@shared/steamkey'
import { UW, type UwApi, type UwState } from '@shared/uwufarm'
import { GC, type GcApi, type GcState } from '@shared/guildclone'
import { DU, type DuApi, type DuState } from '@shared/dump'
import { IDC, type IdcApi, type IdcState } from '@shared/idcollector'
import { GW, type GwApi, type GwState } from '@shared/giveaway'
import { CR, type CrApi, type CrState } from '@shared/cmdrunner'
import { CLIB, type ClibApi, type ClibState } from '@shared/cmdlib'
import { MW, type MwApi, type MwState } from '@shared/msgwiper'
import { UP, type UpApi, type UpState } from '@shared/updater'
import { SYS, type SysApi } from '@shared/system'
import { ID, type IdApi, type IdState, type LeaderCategory } from '@shared/identity'
import type { Api as TrackerApi, InvokeChannel, PushChannel } from '@tracker-shared/ipc'

/**
 * Expose a bridge under `key`, but NEVER let one failure abort the whole preload.
 * Electron throws "Cannot bind an API on top of an existing property on the window
 * object" when `key` collides with a native window property, e.g. the Web
 * Prioritized Task Scheduling API lives at window.scheduler in Chromium. Before
 * this guard, such a throw killed every bridge declared after it, so half the app
 * saw `window.<module>` === undefined and crashed on the first call. Catching here
 * keeps every other bridge alive even if one key ever collides again.
 */
function safeExpose(key: string, bridge: unknown): void {
  try {
    contextBridge.exposeInMainWorld(key, bridge as never)
  } catch (err) {
    // routed into main.log via electron-log's renderer console spy
    console.error(`[preload] exposeInMainWorld('${key}') failed:`, (err as Error)?.message ?? err)
  }
}

// ----------------------------------------------------------------- suite core
const api: SuiteApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.appInfo),
  getSettings: () => ipcRenderer.invoke(IPC.settingsGet),
  setSettings: (patch) => ipcRenderer.invoke(IPC.settingsSet, patch),
  vault: {
    list: () => ipcRenderer.invoke(IPC.vaultList),
    add: (label, token, username = null, cookie = null, partition = null) =>
      ipcRenderer.invoke(IPC.vaultAdd, label, token, username, cookie, partition),
    reveal: (id) => ipcRenderer.invoke(IPC.vaultReveal, id),
    remove: (id) => ipcRenderer.invoke(IPC.vaultRemove, id),
    setToken: (id, token) => ipcRenderer.invoke(IPC.vaultSetToken, id, token),
    setCookie: (id, cookie) => ipcRenderer.invoke(IPC.vaultSetCookie, id, cookie),
    revealCookie: (id) => ipcRenderer.invoke(IPC.vaultRevealCookie, id),
    refresh: (id) => ipcRenderer.invoke(IPC.vaultRefresh, id),
    problems: () => ipcRenderer.invoke(IPC.vaultProblems),
    onProblem: (cb) => {
      const handler = (_e: unknown, p: Parameters<typeof cb>[0]): void => cb(p)
      ipcRenderer.on(IPC.vaultProblem, handler)
      return () => ipcRenderer.removeListener(IPC.vaultProblem, handler)
    }
  },
  token: {
    loginCapture: () => ipcRenderer.invoke(TOKEN.loginCapture),
    localAvailable: () => ipcRenderer.invoke(TOKEN.localAvailable),
    localScan: () => ipcRenderer.invoke(TOKEN.localScan)
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.winMinimize),
    maximizeToggle: () => ipcRenderer.send(IPC.winMaximizeToggle),
    close: () => ipcRenderer.send(IPC.winClose),
    isMaximized: () => ipcRenderer.invoke(IPC.winIsMaximized),
    onMaximizedChanged: (cb) => {
      const handler = (_e: unknown, v: boolean): void => cb(v)
      ipcRenderer.on(IPC.winMaximizedChanged, handler)
      return () => ipcRenderer.removeListener(IPC.winMaximizedChanged, handler)
    }
  }
}
safeExpose('api', api)

// ----------------------------------------------- Quest Tracker module bridge
// Channel lists are duplicated here (not imported at runtime) so the bridge
// stays a flat allowlist; the tracker's shared/ipc.ts owns the source of truth.
const TRACKER_INVOKE: readonly InvokeChannel[] = [
  'state:get', 'quest:save', 'quest:delete', 'quests:clear', 'session:save', 'session:delete',
  'template:save', 'template:delete', 'settings:update', 'settings:reset', 'reminder:snooze',
  'reminder:handle', 'reminder:preview', 'data:export', 'data:import', 'import:ocr', 'external:open',
  'clipboard:write', 'shortcut:pick', 'shortcut:launch', 'image:pick', 'diagnostics:run',
  'diagnostics:export', 'lab:get', 'lab:save-quest', 'lab:delete-quest', 'lab:set-clock',
  'lab:advance', 'lab:progress-tick', 'lab:reset', 'lab:load-scenario', 'lab:test-notification',
  'lab:export', 'lab:import'
]
const TRACKER_PUSH: readonly PushChannel[] = ['state:changed', 'lab:changed', 'nav:goto']

const dqm: TrackerApi = {
  async invoke(channel, ...payload) {
    if (!TRACKER_INVOKE.includes(channel)) throw new Error(`Unknown channel: ${channel}`)
    const res: unknown = await ipcRenderer.invoke(channel, payload[0])
    if (res && typeof res === 'object' && (res as { __ipcError?: boolean }).__ipcError) {
      throw new Error((res as { message: string }).message)
    }
    return res as never
  },
  on(channel, listener) {
    if (!TRACKER_PUSH.includes(channel)) throw new Error(`Unknown event: ${channel}`)
    const wrapped = (_e: IpcRendererEvent, payload: unknown): void => listener(payload as never)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
}
safeExpose('dqm', Object.freeze(dqm))

// ------------------------------------------ Activity Manager module bridge
// Mirrors the origin app's `window.dam`: one invoke (result unwrapped from the
// {ok,data} envelope) and one push event carrying the whole snapshot.
const DAM_CHANNEL = /^[a-z]+:[a-zA-Z]+$/
const DAM_STATE_CHANGED = 'activity:state'

type DamResult = { ok: true; data: unknown } | { ok: false; error: string }

const dam = {
  async invoke(channel: string, ...input: unknown[]): Promise<unknown> {
    if (!DAM_CHANNEL.test(channel)) throw new Error('Invalid channel')
    const res = (await ipcRenderer.invoke(`dam:${channel}`, input[0])) as DamResult
    if (!res.ok) throw new Error(res.error)
    return res.data
  },
  onStateChanged(cb: (snapshot: unknown) => void): () => void {
    const listener = (_e: IpcRendererEvent, snapshot: unknown): void => cb(snapshot)
    ipcRenderer.on(DAM_STATE_CHANGED, listener)
    return () => ipcRenderer.removeListener(DAM_STATE_CHANGED, listener)
  }
}
safeExpose('dam', dam)

// ------------------------------------------------ Fake Games module bridge
const fakegames: FakeGamesApi = {
  getState: () => ipcRenderer.invoke(FG.getState),
  search: (query) => ipcRenderer.invoke(FG.search, query),
  refresh: () => ipcRenderer.invoke(FG.refresh),
  launch: (id) => ipcRenderer.invoke(FG.launch, id),
  stop: (exePath) => ipcRenderer.invoke(FG.stop, exePath),
  stopAll: () => ipcRenderer.invoke(FG.stopAll),
  toggleFav: (id) => ipcRenderer.invoke(FG.toggleFav, id),
  startQuest: (id, minutes) => ipcRenderer.invoke(FG.startQuest, { id, minutes }),
  onChanged: (cb) => {
    const handler = (_e: IpcRendererEvent, s: FakeGamesState): void => cb(s)
    ipcRenderer.on(FG.changed, handler)
    return () => ipcRenderer.removeListener(FG.changed, handler)
  }
}
safeExpose('fakegames', fakegames)

// --------------------------------------- Quest Farm module bridge (token)
const questfarm: QuestFarmApi = {
  getState: () => ipcRenderer.invoke(QF2.getState),
  useToken: (opts) => ipcRenderer.invoke(QF2.useToken, opts),
  forget: () => ipcRenderer.invoke(QF2.forget),
  scan: () => ipcRenderer.invoke(QF2.scan),
  start: (opts) => ipcRenderer.invoke(QF2.start, opts),
  stop: () => ipcRenderer.invoke(QF2.stop),
  oauthList: () => ipcRenderer.invoke(QF2.oauthList),
  oauthRevoke: (id) => ipcRenderer.invoke(QF2.oauthRevoke, id),
  setCookie: (cookie) => ipcRenderer.invoke(QF2.setCookie, cookie),
  autoCookie: () => ipcRenderer.invoke(QF2.autoCookie),
  journal: () => ipcRenderer.invoke(QF2.journal),
  clearJournal: () => ipcRenderer.invoke(QF2.clearJournal),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, ev: QfEvent): void => cb(ev)
    ipcRenderer.on(QF2.event, handler)
    return () => ipcRenderer.removeListener(QF2.event, handler)
  }
}
safeExpose('questfarm', questfarm)

// ---------------------------------------- Auto-Bump module bridge (token)
const autobump: AutoBumpApi = {
  getState: () => ipcRenderer.invoke(AB.getState),
  setAccount: (id) => ipcRenderer.invoke(AB.setAccount, id),
  connect: () => ipcRenderer.invoke(AB.connect),
  disconnect: () => ipcRenderer.invoke(AB.disconnect),
  guilds: () => ipcRenderer.invoke(AB.guilds),
  channels: (guildId) => ipcRenderer.invoke(AB.channels, guildId),
  commands: (channelId) => ipcRenderer.invoke(AB.commands, channelId),
  saveTask: (data) => ipcRenderer.invoke(AB.saveTask, data),
  removeTask: (id) => ipcRenderer.invoke(AB.removeTask, id),
  startTask: (id) => ipcRenderer.invoke(AB.startTask, id),
  stopTask: (id) => ipcRenderer.invoke(AB.stopTask, id),
  bumpNow: (id) => ipcRenderer.invoke(AB.bumpNow, id),
  onLog: (cb) => {
    const handler = (_e: IpcRendererEvent, l: AbLog): void => cb(l)
    ipcRenderer.on(AB.log, handler)
    return () => ipcRenderer.removeListener(AB.log, handler)
  },
  onTasks: (cb) => {
    const handler = (_e: IpcRendererEvent, tasks: AbTask[]): void => cb(tasks)
    ipcRenderer.on(AB.tasks, handler)
    return () => ipcRenderer.removeListener(AB.tasks, handler)
  },
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: AbState): void => cb(s)
    ipcRenderer.on(AB.event, handler)
    return () => ipcRenderer.removeListener(AB.event, handler)
  }
}
safeExpose('autobump', autobump)

// ------------------------------------------ Badges module bridge (token)
const badges: BadgesApi = {
  getState: () => ipcRenderer.invoke(BG.getState),
  useToken: (opts) => ipcRenderer.invoke(BG.useToken, opts),
  setAccount: (id) => ipcRenderer.invoke(BG.setAccount, id),
  forget: () => ipcRenderer.invoke(BG.forget),
  setCookie: (cookie) => ipcRenderer.invoke(BG.setCookie, cookie),
  pickExe: () => ipcRenderer.invoke(BG.pickExe),
  setFingerprint: (opts) => ipcRenderer.invoke(BG.setFingerprint, opts),
  refreshProfile: () => ipcRenderer.invoke(BG.refreshProfile),
  gameHours: (opts) => ipcRenderer.invoke(BG.gameHours, opts),
  gamesPlayed: (opts) => ipcRenderer.invoke(BG.gamesPlayed, opts),
  stream: (opts) => ipcRenderer.invoke(BG.stream, opts),
  stopStream: () => ipcRenderer.invoke(BG.stopStream),
  liveIdleStart: (opts) => ipcRenderer.invoke(BG.liveIdleStart, opts),
  liveIdleStop: () => ipcRenderer.invoke(BG.liveIdleStop),
  importState: (data) => ipcRenderer.invoke(BG.importState, data),
  clear: () => ipcRenderer.invoke(BG.clear),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: BgState): void => cb(s)
    ipcRenderer.on(BG.event, handler)
    return () => ipcRenderer.removeListener(BG.event, handler)
  }
}
safeExpose('badges', badges)

// ----------------------------------------- Twitch Notif module bridge (bot)
const twitch: TwApi = {
  getState: () => ipcRenderer.invoke(TW.getState),
  addBot: (label, token) => ipcRenderer.invoke(TW.addBot, label, token),
  removeBot: (id) => ipcRenderer.invoke(TW.removeBot, id),
  setTwitchApp: (clientId, clientSecret) => ipcRenderer.invoke(TW.setTwitchApp, clientId, clientSecret),
  listChannels: (botId) => ipcRenderer.invoke(TW.listChannels, botId),
  saveWatch: (data) => ipcRenderer.invoke(TW.saveWatch, data),
  removeWatch: (id) => ipcRenderer.invoke(TW.removeWatch, id),
  toggleWatch: (id, enabled) => ipcRenderer.invoke(TW.toggleWatch, id, enabled),
  testWatch: (id) => ipcRenderer.invoke(TW.testWatch, id),
  checkNow: () => ipcRenderer.invoke(TW.checkNow),
  setPollInterval: (sec) => ipcRenderer.invoke(TW.setInterval, sec),
  setKeepOnline: (on, presenceText) => ipcRenderer.invoke(TW.setKeepOnline, on, presenceText),
  setBotPresence: (botId, presence) => ipcRenderer.invoke(TW.setBotPresence, botId, presence),
  setBotUsername: (botId, username) => ipcRenderer.invoke(TW.setBotUsername, botId, username),
  setBotAvatar: (botId) => ipcRenderer.invoke(TW.setBotAvatar, botId),
  setBotBanner: (botId) => ipcRenderer.invoke(TW.setBotBanner, botId),
  listBotGuilds: (botId) => ipcRenderer.invoke(TW.listBotGuilds, botId),
  leaveBotGuild: (botId, guildId) => ipcRenderer.invoke(TW.leaveBotGuild, botId, guildId),
  clearLogs: () => ipcRenderer.invoke(TW.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TwState): void => cb(s)
    ipcRenderer.on(TW.event, handler)
    return () => ipcRenderer.removeListener(TW.event, handler)
  }
}
safeExpose('twitch', twitch)

// ------------------------------------------------ DB Search module bridge
const dbsearch: DsApi = {
  pickFolder: () => ipcRenderer.invoke(DS.pickFolder),
  search: (opts) => ipcRenderer.invoke(DS.search, opts),
  cancel: () => ipcRenderer.invoke(DS.cancel),
  onProgress: (cb) => {
    const handler = (_e: IpcRendererEvent, p: DsProgress): void => cb(p)
    ipcRenderer.on(DS.progress, handler)
    return () => ipcRenderer.removeListener(DS.progress, handler)
  }
}
safeExpose('dbsearch', dbsearch)

// ------------------------------------------- Greeter welcome module bridge (bot)
const greeter: GrApi = {
  getState: () => ipcRenderer.invoke(GR.getState),
  addBot: (label, token) => ipcRenderer.invoke(GR.addBot, label, token),
  removeBot: (id) => ipcRenderer.invoke(GR.removeBot, id),
  listGuilds: (botId) => ipcRenderer.invoke(GR.listGuilds, botId),
  saveWelcome: (data) => ipcRenderer.invoke(GR.saveWelcome, data),
  removeWelcome: (id) => ipcRenderer.invoke(GR.removeWelcome, id),
  toggleWelcome: (id, enabled) => ipcRenderer.invoke(GR.toggleWelcome, id, enabled),
  testWelcome: (id) => ipcRenderer.invoke(GR.testWelcome, id),
  start: () => ipcRenderer.invoke(GR.start),
  stop: () => ipcRenderer.invoke(GR.stop),
  clearLogs: () => ipcRenderer.invoke(GR.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GrState): void => cb(s)
    ipcRenderer.on(GR.event, handler)
    return () => ipcRenderer.removeListener(GR.event, handler)
  }
}
safeExpose('greeter', greeter)

const ttsbot: TtsApi = {
  getState: () => ipcRenderer.invoke(TTS.getState),
  addBot: (label, token) => ipcRenderer.invoke(TTS.addBot, label, token),
  listGuilds: (botId) => ipcRenderer.invoke(TTS.listGuilds, botId),
  searchMembers: (botId, guildId, query) => ipcRenderer.invoke(TTS.searchMembers, botId, guildId, query),
  listVoices: () => ipcRenderer.invoke(TTS.listVoices),
  saveProfile: (p) => ipcRenderer.invoke(TTS.saveProfile, p),
  removeProfile: (botId, guildId) => ipcRenderer.invoke(TTS.removeProfile, botId, guildId),
  setRunning: (on) => ipcRenderer.invoke(TTS.setRunning, on),
  preview: (p) => ipcRenderer.invoke(TTS.preview, p),
  saveWords: (botId, words) => ipcRenderer.invoke(TTS.saveWords, botId, words),
  control: (botId, guildId, action) => ipcRenderer.invoke(TTS.control, botId, guildId, action),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TtsState): void => cb(s)
    ipcRenderer.on(TTS.event, handler)
    return () => ipcRenderer.removeListener(TTS.event, handler)
  }
}
safeExpose('ttsbot', ttsbot)

const ttsvoice: TtsLocalApi = {
  state: () => ipcRenderer.invoke(TTS_LOCAL.state),
  download: (id) => ipcRenderer.invoke(TTS_LOCAL.download, id),
  cancel: (id) => ipcRenderer.invoke(TTS_LOCAL.cancel, id),
  remove: (id) => ipcRenderer.invoke(TTS_LOCAL.remove, id),
  accept: (id) => ipcRenderer.invoke(TTS_LOCAL.accept, id),
  licence: (id) => ipcRenderer.invoke(TTS_LOCAL.licence, id),
  listen: (voiceId) => ipcRenderer.invoke(TTS_LOCAL.listen, voiceId),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TtsLocalState[]): void => cb(s)
    ipcRenderer.on(TTS_LOCAL.event, handler)
    return () => ipcRenderer.removeListener(TTS_LOCAL.event, handler)
  }
}
safeExpose('ttsvoice', ttsvoice)

const servermod: ServerModApi = {
  getState: () => ipcRenderer.invoke(SVM.getState),
  setBot: (botId) => ipcRenderer.invoke(SVM.setBot, botId),
  addBot: (label, token) => ipcRenderer.invoke(SVM.addBot, label, token),
  removeBot: (botId) => ipcRenderer.invoke(SVM.removeBot, botId),
  setGuildConfig: (botId, guildId, patch) => ipcRenderer.invoke(SVM.setGuildConfig, botId, guildId, patch),
  setBotEnabled: (botId, enabled) => ipcRenderer.invoke(SVM.setBotEnabled, botId, enabled),
  listRoles: (botId, guildId) => ipcRenderer.invoke(SVM.listRoles, botId, guildId),
  listChannels: (botId, guildId) => ipcRenderer.invoke(SVM.listChannels, botId, guildId),
  getSanctions: (botId, guildId, userId) => ipcRenderer.invoke(SVM.getSanctions, botId, guildId, userId),
  runCommand: (botId, guildId, channelId, text) => ipcRenderer.invoke(SVM.runCommand, botId, guildId, channelId, text),
  start: () => ipcRenderer.invoke(SVM.start),
  stop: () => ipcRenderer.invoke(SVM.stop),
  clearLogs: () => ipcRenderer.invoke(SVM.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SvmState): void => cb(s)
    ipcRenderer.on(SVM.event, handler)
    return () => ipcRenderer.removeListener(SVM.event, handler)
  }
}
safeExpose('servermod', servermod)

// ------------------------------------------- Phone Link module bridge
const link: LinkApi = {
  getState: () => ipcRenderer.invoke(LINK.getState),
  setEnabled: (on) => ipcRenderer.invoke(LINK.setEnabled, on),
  beginPair: (relay) => ipcRenderer.invoke(LINK.beginPair, relay),
  unpair: () => ipcRenderer.invoke(LINK.unpair),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: LinkUiState): void => cb(s)
    ipcRenderer.on(LINK.event, handler)
    return () => ipcRenderer.removeListener(LINK.event, handler)
  }
}
safeExpose('link', link)

// ------------------------------------------- Ticket Manager module bridge
const tickets: TkApi = {
  getState: () => ipcRenderer.invoke(TK.getState),
  addBot: (label, token) => ipcRenderer.invoke(TK.addBot, label, token),
  removeBot: (id) => ipcRenderer.invoke(TK.removeBot, id),
  listGuilds: (botId) => ipcRenderer.invoke(TK.listGuilds, botId),
  savePanel: (data) => ipcRenderer.invoke(TK.savePanel, data),
  removePanel: (id) => ipcRenderer.invoke(TK.removePanel, id),
  togglePanel: (id, enabled) => ipcRenderer.invoke(TK.togglePanel, id, enabled),
  postPanel: (id) => ipcRenderer.invoke(TK.postPanel, id),
  closeTicket: (channelId) => ipcRenderer.invoke(TK.closeTicket, channelId),
  start: () => ipcRenderer.invoke(TK.start),
  stop: () => ipcRenderer.invoke(TK.stop),
  clearLogs: () => ipcRenderer.invoke(TK.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TkState): void => cb(s)
    ipcRenderer.on(TK.event, handler)
    return () => ipcRenderer.removeListener(TK.event, handler)
  }
}
safeExpose('tickets', tickets)

// ------------------------------------------- Bot Hub module bridge (bots)
const bothub: BhApi = {
  getState: () => ipcRenderer.invoke(BH.getState),
  addBot: (label, token) => ipcRenderer.invoke(BH.addBot, label, token),
  removeBot: (id) => ipcRenderer.invoke(BH.removeBot, id),
  setModule: (moduleId, botId, on) => ipcRenderer.invoke(BH.setModule, moduleId, botId, on),
  preview: (botId) => ipcRenderer.invoke(BH.preview, botId),
  unpreview: (botId) => ipcRenderer.invoke(BH.unpreview, botId),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: BhState): void => cb(s)
    ipcRenderer.on(BH.event, handler)
    return () => ipcRenderer.removeListener(BH.event, handler)
  }
}
safeExpose('bothub', bothub)

// ------------------------------------------- Auto-updater + logs bridge
const updater: UpApi = {
  getState: () => ipcRenderer.invoke(UP.getState),
  check: () => ipcRenderer.invoke(UP.check),
  install: () => ipcRenderer.invoke(UP.install),
  openLogs: () => ipcRenderer.invoke(UP.openLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: UpState): void => cb(s)
    ipcRenderer.on(UP.event, handler)
    return () => ipcRenderer.removeListener(UP.event, handler)
  }
}
safeExpose('updater', updater)

// ------------------------------------------- System info (About page)
const system: SysApi = {
  info: () => ipcRenderer.invoke(SYS.info)
}
safeExpose('system', system)

// ------------------------------------------- App identity / admin bridge
const identity: IdApi = {
  getState: () => ipcRenderer.invoke(ID.getState),
  setEnabled: (on) => ipcRenderer.invoke(ID.setEnabled, on),
  login: () => ipcRenderer.invoke(ID.login),
  logout: () => ipcRenderer.invoke(ID.logout),
  refresh: () => ipcRenderer.invoke(ID.refresh),
  adminStats: () => ipcRenderer.invoke(ID.adminStats),
  adminUsers: () => ipcRenderer.invoke(ID.adminUsers),
  adminSearch: (query) => ipcRenderer.invoke(ID.adminSearch, query),
  adminBadge: (discordId, badge, action) => ipcRenderer.invoke(ID.adminBadge, discordId, badge, action),
  adminRole: (discordId, role, action) => ipcRenderer.invoke(ID.adminRole, discordId, role, action),
  adminBan: (kind, value, reason) => ipcRenderer.invoke(ID.adminBan, kind, value, reason),
  adminUnban: (kind, value) => ipcRenderer.invoke(ID.adminUnban, kind, value),
  adminBanlist: () => ipcRenderer.invoke(ID.adminBanlist),
  adminProfiles: () => ipcRenderer.invoke(ID.adminProfiles),
  setProfile: (bio) => ipcRenderer.invoke(ID.setProfile, bio),
  publicStats: () => ipcRenderer.invoke(ID.publicStats),
  leaderboard: (by: LeaderCategory) => ipcRenderer.invoke(ID.leaderboard, by),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: IdState): void => cb(s)
    ipcRenderer.on(ID.event, handler)
    return () => ipcRenderer.removeListener(ID.event, handler)
  }
}
safeExpose('identity', identity)

// ------------------------------------------------ Stats module bridge (token)
const stats: StatsApi = {
  list: () => ipcRenderer.invoke(STATS.list),
  start: (id) => ipcRenderer.invoke(STATS.start, id),
  stop: (id) => ipcRenderer.invoke(STATS.stop, id),
  summary: (id, period) => ipcRenderer.invoke(STATS.summary, id, period),
  reset: (id) => ipcRenderer.invoke(STATS.reset, id),
  onAccounts: (cb) => {
    const handler = (_e: IpcRendererEvent, a: StatAccount[]): void => cb(a)
    ipcRenderer.on(STATS.accounts, handler)
    return () => ipcRenderer.removeListener(STATS.accounts, handler)
  },
  onTick: (cb) => {
    const handler = (_e: IpcRendererEvent, id: string): void => cb(id)
    ipcRenderer.on(STATS.tick, handler)
    return () => ipcRenderer.removeListener(STATS.tick, handler)
  }
}
safeExpose('stats', stats)

// ----------------------------------------- Server Manager module bridge (token)
const servermgr: SmApi = {
  connect: (accountId) => ipcRenderer.invoke(SM.connect, accountId),
  refresh: (accountId) => ipcRenderer.invoke(SM.refresh, accountId),
  leave: (accountId, guildIds) => ipcRenderer.invoke(SM.leave, accountId, guildIds),
  disconnect: (accountId) => ipcRenderer.invoke(SM.disconnect, accountId),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SmState): void => cb(s)
    ipcRenderer.on(SM.event, handler)
    return () => ipcRenderer.removeListener(SM.event, handler)
  }
}
safeExpose('servermgr', servermgr)

// ---------------------------------------------- Webhook Studio module bridge
const webhookstudio: WhApi = {
  getState: () => ipcRenderer.invoke(WH.getState),
  save: (name, url, id) => ipcRenderer.invoke(WH.save, name, url, id ?? null),
  remove: (id) => ipcRenderer.invoke(WH.remove, id),
  send: (hookId, msg) => ipcRenderer.invoke(WH.send, hookId, msg),
  test: (hookId) => ipcRenderer.invoke(WH.test, hookId),
  deleteByUrl: (url) => ipcRenderer.invoke(WH.deleteUrl, url),
  clearLog: () => ipcRenderer.invoke(WH.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: WhState): void => cb(s)
    ipcRenderer.on(WH.event, handler)
    return () => ipcRenderer.removeListener(WH.event, handler)
  }
}
safeExpose('webhookstudio', webhookstudio)

// -------------------------------------------- Message Scheduler module bridge
const scheduler: SchApi = {
  getState: () => ipcRenderer.invoke(SCH.getState),
  save: (job) => ipcRenderer.invoke(SCH.save, job),
  remove: (id) => ipcRenderer.invoke(SCH.remove, id),
  toggle: (id) => ipcRenderer.invoke(SCH.toggle, id),
  runNow: (id) => ipcRenderer.invoke(SCH.runNow, id),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SchedState): void => cb(s)
    ipcRenderer.on(SCH.event, handler)
    return () => ipcRenderer.removeListener(SCH.event, handler)
  }
}
safeExpose('msgscheduler', scheduler)

// ------------------------------------------------ Notification center bridge
const notifcenter: NotifApi = {
  get: () => ipcRenderer.invoke(NC.get),
  set: (patch) => ipcRenderer.invoke(NC.set, patch),
  test: () => ipcRenderer.invoke(NC.test),
  onItem: (cb) => {
    const handler = (_e: IpcRendererEvent, item: NotifItem): void => cb(item)
    ipcRenderer.on(NC.item, handler)
    return () => ipcRenderer.removeListener(NC.item, handler)
  }
}
safeExpose('notifcenter', notifcenter)

// ------------------------------------------- Friend Manager module bridge (token)
const friendmgr: FrApi = {
  load: (accountId) => ipcRenderer.invoke(FR.load, accountId),
  remove: (accountId, userIds) => ipcRenderer.invoke(FR.remove, accountId, userIds),
  accept: (accountId, userId) => ipcRenderer.invoke(FR.accept, accountId, userId),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: FrState): void => cb(s)
    ipcRenderer.on(FR.event, handler)
    return () => ipcRenderer.removeListener(FR.event, handler)
  }
}
safeExpose('friendmgr', friendmgr)

// ------------------------------------------------- Backup Center module bridge
const backup: BkApi = {
  info: () => ipcRenderer.invoke(BK.info),
  exportBackup: () => ipcRenderer.invoke(BK.export),
  importBackup: () => ipcRenderer.invoke(BK.import)
}
safeExpose('backup', backup)

// ------------------------------------------- Rich Presence module bridge
const richpresence: PrApi = {
  getState: () => ipcRenderer.invoke(PR.getState),
  setConfig: (patch) => ipcRenderer.invoke(PR.setConfig, patch),
  start: () => ipcRenderer.invoke(PR.start),
  stop: () => ipcRenderer.invoke(PR.stop),
  clearLogs: () => ipcRenderer.invoke(PR.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PrState): void => cb(s)
    ipcRenderer.on(PR.event, handler)
    return () => ipcRenderer.removeListener(PR.event, handler)
  }
}
safeExpose('richpresence', richpresence)

// ------------------------------------------- Dynamic Values module bridge
const dynvalues: DvApi = {
  getState: () => ipcRenderer.invoke(DV.getState),
  save: (value, previousKey) => ipcRenderer.invoke(DV.save, value, previousKey ?? null),
  remove: (key) => ipcRenderer.invoke(DV.remove, key),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: DvState): void => cb(s)
    ipcRenderer.on(DV.event, handler)
    return () => ipcRenderer.removeListener(DV.event, handler)
  }
}
safeExpose('dynvalues', dynvalues)

// ------------------------------------------- Lyrics module bridge
const lyrics: LyApi = {
  getState: () => ipcRenderer.invoke(LY.getState),
  search: (query) => ipcRenderer.invoke(LY.search, query),
  start: (trackId) => ipcRenderer.invoke(LY.start, trackId),
  stop: () => ipcRenderer.invoke(LY.stop),
  restart: () => ipcRenderer.invoke(LY.restart),
  setConfig: (patch) => ipcRenderer.invoke(LY.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(LY.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: LyState): void => cb(s)
    ipcRenderer.on(LY.event, handler)
    return () => ipcRenderer.removeListener(LY.event, handler)
  }
}
safeExpose('lyrics', lyrics)

// ------------------------------------------- Voice Manager module bridge
const voicemanager: VmApi = {
  getState: () => ipcRenderer.invoke(VM.getState),
  setAccount: (id) => ipcRenderer.invoke(VM.setAccount, id),
  connect: () => ipcRenderer.invoke(VM.connect),
  disconnect: () => ipcRenderer.invoke(VM.disconnect),
  join: (channelId) => ipcRenderer.invoke(VM.join, channelId),
  leave: () => ipcRenderer.invoke(VM.leave),
  setFlag: (flag, on) => ipcRenderer.invoke(VM.setFlag, { flag, on }),
  setAutomation: (patch) => ipcRenderer.invoke(VM.setAutomation, patch),
  clearHistory: () => ipcRenderer.invoke(VM.clearHistory),
  setSecondaries: (ids) => ipcRenderer.invoke(VM.setSecondaries, ids),
  joinAll: (channelId) => ipcRenderer.invoke(VM.joinAll, channelId),
  leaveAll: () => ipcRenderer.invoke(VM.leaveAll),
  leaveSecondary: (id) => ipcRenderer.invoke(VM.leaveSecondary, id),
  clearLogs: () => ipcRenderer.invoke(VM.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: VmState): void => cb(s)
    ipcRenderer.on(VM.event, handler)
    return () => ipcRenderer.removeListener(VM.event, handler)
  }
}
safeExpose('voicemanager', voicemanager)

// ------------------------------------------- Welcome & anti-raid module bridge
const welcome: WgApi = {
  getState: () => ipcRenderer.invoke(WG.getState),
  setAccount: (id) => ipcRenderer.invoke(WG.setAccount, id),
  connect: () => ipcRenderer.invoke(WG.connect),
  disconnect: () => ipcRenderer.invoke(WG.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(WG.setConfig, patch),
  testWelcome: () => ipcRenderer.invoke(WG.testWelcome),
  resetRaid: () => ipcRenderer.invoke(WG.resetRaid),
  clearLogs: () => ipcRenderer.invoke(WG.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: WgState): void => cb(s)
    ipcRenderer.on(WG.event, handler)
    return () => ipcRenderer.removeListener(WG.event, handler)
  }
}
safeExpose('welcome', welcome)

// ------------------------------------------- AFK auto-reply module bridge
const afk: AfkApi = {
  getState: () => ipcRenderer.invoke(AFK.getState),
  setAccount: (id) => ipcRenderer.invoke(AFK.setAccount, id),
  connect: () => ipcRenderer.invoke(AFK.connect),
  disconnect: () => ipcRenderer.invoke(AFK.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(AFK.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(AFK.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(AFK.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: AfkState): void => cb(s)
    ipcRenderer.on(AFK.event, handler)
    return () => ipcRenderer.removeListener(AFK.event, handler)
  }
}
safeExpose('afk', afk)

// ------------------------------------------- GIF Favorites Transfer bridge
const giffavtransfer: GftApi = {
  getState: () => ipcRenderer.invoke(GFT.getState),
  setSource: (id) => ipcRenderer.invoke(GFT.setSource, id),
  setTarget: (id) => ipcRenderer.invoke(GFT.setTarget, id),
  preview: () => ipcRenderer.invoke(GFT.preview),
  transfer: () => ipcRenderer.invoke(GFT.transfer),
  restore: () => ipcRenderer.invoke(GFT.restore),
  openFolder: () => ipcRenderer.invoke(GFT.openFolder),
  clearLog: () => ipcRenderer.invoke(GFT.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GftState): void => cb(s)
    ipcRenderer.on(GFT.event, handler)
    return () => ipcRenderer.removeListener(GFT.event, handler)
  }
}
safeExpose('giffavtransfer', giffavtransfer)

// ------------------------------------------- Auto-accept friends module bridge
const autofriend: AfApi = {
  getState: () => ipcRenderer.invoke(AF.getState),
  setAccount: (id) => ipcRenderer.invoke(AF.setAccount, id),
  connect: () => ipcRenderer.invoke(AF.connect),
  disconnect: () => ipcRenderer.invoke(AF.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(AF.setEnabled, on),
  setMessage: (m) => ipcRenderer.invoke(AF.setMessage, m),
  clearLog: () => ipcRenderer.invoke(AF.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: AfState): void => cb(s)
    ipcRenderer.on(AF.event, handler)
    return () => ipcRenderer.removeListener(AF.event, handler)
  }
}
safeExpose('autofriend', autofriend)

// ------------------------------------------- Auto DM Closer module bridge
const dmcloser: DcApi = {
  getState: () => ipcRenderer.invoke(DC.getState),
  setAccount: (id) => ipcRenderer.invoke(DC.setAccount, id),
  connect: () => ipcRenderer.invoke(DC.connect),
  disconnect: () => ipcRenderer.invoke(DC.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(DC.setEnabled, on),
  setAction: (action) => ipcRenderer.invoke(DC.setAction, action),
  addEntry: (userId) => ipcRenderer.invoke(DC.addEntry, userId),
  removeEntry: (userId) => ipcRenderer.invoke(DC.removeEntry, userId),
  closeNow: (userId) => ipcRenderer.invoke(DC.closeNow, userId),
  clearLog: () => ipcRenderer.invoke(DC.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: DcState): void => cb(s)
    ipcRenderer.on(DC.event, handler)
    return () => ipcRenderer.removeListener(DC.event, handler)
  }
}
safeExpose('dmcloser', dmcloser)

// ------------------------------------------- Fake Pings module bridge
const fakepings: FpApi = {
  getState: () => ipcRenderer.invoke(FP.getState),
  setAccount: (id) => ipcRenderer.invoke(FP.setAccount, id),
  connect: () => ipcRenderer.invoke(FP.connect),
  disconnect: () => ipcRenderer.invoke(FP.disconnect),
  send: (channelId, amount) => ipcRenderer.invoke(FP.send, channelId, amount),
  clearLog: () => ipcRenderer.invoke(FP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: FpState): void => cb(s)
    ipcRenderer.on(FP.event, handler)
    return () => ipcRenderer.removeListener(FP.event, handler)
  }
}
safeExpose('fakepings', fakepings)

// ------------------------------------------- Account Cleaner module bridge
const cleaner: ClApi = {
  getState: () => ipcRenderer.invoke(CL.getState),
  setAccount: (id) => ipcRenderer.invoke(CL.setAccount, id),
  connect: () => ipcRenderer.invoke(CL.connect),
  disconnect: () => ipcRenderer.invoke(CL.disconnect),
  run: (task) => ipcRenderer.invoke(CL.run, task),
  stop: (task) => ipcRenderer.invoke(CL.stop, task),
  clearLog: () => ipcRenderer.invoke(CL.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: ClState): void => cb(s)
    ipcRenderer.on(CL.event, handler)
    return () => ipcRenderer.removeListener(CL.event, handler)
  }
}
safeExpose('cleaner', cleaner)

// ------------------------------------------- Auto React module bridge
const autoreact: ArApi = {
  getState: () => ipcRenderer.invoke(AR.getState),
  setAccount: (id) => ipcRenderer.invoke(AR.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(AR.setConfig, patch),
  connect: () => ipcRenderer.invoke(AR.connect),
  disconnect: () => ipcRenderer.invoke(AR.disconnect),
  clearLog: () => ipcRenderer.invoke(AR.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: ArState): void => cb(s)
    ipcRenderer.on(AR.event, handler)
    return () => ipcRenderer.removeListener(AR.event, handler)
  }
}
safeExpose('autoreact', autoreact)

// ------------------------------------------- Bot Checker module bridge
const botchecker: BcApi = {
  getState: () => ipcRenderer.invoke(BC.getState),
  setAccount: (id) => ipcRenderer.invoke(BC.setAccount, id),
  connect: () => ipcRenderer.invoke(BC.connect),
  disconnect: () => ipcRenderer.invoke(BC.disconnect),
  scan: (guildId) => ipcRenderer.invoke(BC.scan, guildId),
  clearLog: () => ipcRenderer.invoke(BC.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: BcState): void => cb(s)
    ipcRenderer.on(BC.event, handler)
    return () => ipcRenderer.removeListener(BC.event, handler)
  }
}
safeExpose('botchecker', botchecker)

// ------------------------------------------- Auto Message Sender module bridge
const automsg: AmApi = {
  getState: () => ipcRenderer.invoke(AM.getState),
  setAccount: (id) => ipcRenderer.invoke(AM.setAccount, id),
  connect: () => ipcRenderer.invoke(AM.connect),
  disconnect: () => ipcRenderer.invoke(AM.disconnect),
  addTask: (task) => ipcRenderer.invoke(AM.addTask, task),
  removeTask: (id) => ipcRenderer.invoke(AM.removeTask, id),
  startTask: (id) => ipcRenderer.invoke(AM.startTask, id),
  stopTask: (id) => ipcRenderer.invoke(AM.stopTask, id),
  stopAll: () => ipcRenderer.invoke(AM.stopAll),
  clearLog: () => ipcRenderer.invoke(AM.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: AmState): void => cb(s)
    ipcRenderer.on(AM.event, handler)
    return () => ipcRenderer.removeListener(AM.event, handler)
  }
}
safeExpose('automsg', automsg)

// ------------------------------------------- Check VC module bridge
const checkvc: CvApi = {
  getState: () => ipcRenderer.invoke(CV.getState),
  setAccount: (id) => ipcRenderer.invoke(CV.setAccount, id),
  connect: () => ipcRenderer.invoke(CV.connect),
  disconnect: () => ipcRenderer.invoke(CV.disconnect),
  check: (userId) => ipcRenderer.invoke(CV.check, userId),
  clearLog: () => ipcRenderer.invoke(CV.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: CvState): void => cb(s)
    ipcRenderer.on(CV.event, handler)
    return () => ipcRenderer.removeListener(CV.event, handler)
  }
}
safeExpose('checkvc', checkvc)

// ------------------------------------------- Crypto TX Checker module bridge
const cryptotx: CxApi = {
  getState: () => ipcRenderer.invoke(CX.getState),
  setToken: (token) => ipcRenderer.invoke(CX.setToken, token),
  check: (txid) => ipcRenderer.invoke(CX.check, txid),
  clearLog: () => ipcRenderer.invoke(CX.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: CxState): void => cb(s)
    ipcRenderer.on(CX.event, handler)
    return () => ipcRenderer.removeListener(CX.event, handler)
  }
}
safeExpose('cryptotx', cryptotx)

// ------------------------------------------- DM Logger module bridge
const dmlogger: DlApi = {
  getState: () => ipcRenderer.invoke(DL.getState),
  setAccount: (id) => ipcRenderer.invoke(DL.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(DL.setConfig, patch),
  connect: () => ipcRenderer.invoke(DL.connect),
  disconnect: () => ipcRenderer.invoke(DL.disconnect),
  test: () => ipcRenderer.invoke(DL.test),
  clearLog: () => ipcRenderer.invoke(DL.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: DlState): void => cb(s)
    ipcRenderer.on(DL.event, handler)
    return () => ipcRenderer.removeListener(DL.event, handler)
  }
}
safeExpose('dmlogger', dmlogger)

// ------------------------------------------- Emoji Copier module bridge
const emojicopier: EcApi = {
  getState: () => ipcRenderer.invoke(EC.getState),
  setAccount: (id) => ipcRenderer.invoke(EC.setAccount, id),
  connect: () => ipcRenderer.invoke(EC.connect),
  disconnect: () => ipcRenderer.invoke(EC.disconnect),
  copy: (opts) => ipcRenderer.invoke(EC.copy, opts),
  cancel: () => ipcRenderer.invoke(EC.cancel),
  clearLog: () => ipcRenderer.invoke(EC.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: EcState): void => cb(s)
    ipcRenderer.on(EC.event, handler)
    return () => ipcRenderer.removeListener(EC.event, handler)
  }
}
safeExpose('emojicopier', emojicopier)

// ------------------------------------------- Ghost Ping Logger module bridge
const ghostping: GpApi = {
  getState: () => ipcRenderer.invoke(GP.getState),
  setAccount: (id) => ipcRenderer.invoke(GP.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(GP.setConfig, patch),
  connect: () => ipcRenderer.invoke(GP.connect),
  disconnect: () => ipcRenderer.invoke(GP.disconnect),
  test: () => ipcRenderer.invoke(GP.test),
  clearLog: () => ipcRenderer.invoke(GP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GpState): void => cb(s)
    ipcRenderer.on(GP.event, handler)
    return () => ipcRenderer.removeListener(GP.event, handler)
  }
}
safeExpose('ghostping', ghostping)

// ------------------------------------------- GIF Forwarder module bridge
const gifforward: GfApi = {
  getState: () => ipcRenderer.invoke(GF.getState),
  setAccount: (id) => ipcRenderer.invoke(GF.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(GF.setConfig, patch),
  connect: () => ipcRenderer.invoke(GF.connect),
  disconnect: () => ipcRenderer.invoke(GF.disconnect),
  addIgnore: (channelId) => ipcRenderer.invoke(GF.addIgnore, channelId),
  removeIgnore: (channelId) => ipcRenderer.invoke(GF.removeIgnore, channelId),
  clearLog: () => ipcRenderer.invoke(GF.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GfState): void => cb(s)
    ipcRenderer.on(GF.event, handler)
    return () => ipcRenderer.removeListener(GF.event, handler)
  }
}
safeExpose('gifforward', gifforward)

// ------------------------------------------- Guild Tag Changer module bridge
const guildtag: GtApi = {
  getState: () => ipcRenderer.invoke(GT.getState),
  setAccount: (id) => ipcRenderer.invoke(GT.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(GT.setConfig, patch),
  connect: () => ipcRenderer.invoke(GT.connect),
  disconnect: () => ipcRenderer.invoke(GT.disconnect),
  start: () => ipcRenderer.invoke(GT.start),
  stop: () => ipcRenderer.invoke(GT.stop),
  applyNow: (index) => ipcRenderer.invoke(GT.applyNow, index),
  clearLog: () => ipcRenderer.invoke(GT.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GtState): void => cb(s)
    ipcRenderer.on(GT.event, handler)
    return () => ipcRenderer.removeListener(GT.event, handler)
  }
}
safeExpose('guildtag', guildtag)

// ------------------------------------------- Global User Search module bridge
const usersearch: UsApi = {
  getState: () => ipcRenderer.invoke(US.getState),
  setAccount: (id) => ipcRenderer.invoke(US.setAccount, id),
  connect: () => ipcRenderer.invoke(US.connect),
  disconnect: () => ipcRenderer.invoke(US.disconnect),
  search: (userId) => ipcRenderer.invoke(US.search, userId),
  clearLog: () => ipcRenderer.invoke(US.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: UsState): void => cb(s)
    ipcRenderer.on(US.event, handler)
    return () => ipcRenderer.removeListener(US.event, handler)
  }
}
safeExpose('usersearch', usersearch)

// ------------------------------------------- Get Profile module bridge
const getprofile: PfApi = {
  getState: () => ipcRenderer.invoke(PF.getState),
  setAccount: (id) => ipcRenderer.invoke(PF.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(PF.setConfig, patch),
  connect: () => ipcRenderer.invoke(PF.connect),
  disconnect: () => ipcRenderer.invoke(PF.disconnect),
  render: (userId) => ipcRenderer.invoke(PF.render, userId),
  reveal: () => ipcRenderer.invoke(PF.reveal),
  clearLog: () => ipcRenderer.invoke(PF.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PfState): void => cb(s)
    ipcRenderer.on(PF.event, handler)
    return () => ipcRenderer.removeListener(PF.event, handler)
  }
}
safeExpose('getprofile', getprofile)

// ------------------------------------------- Invite Lookup module bridge
const invitelookup: IlApi = {
  getState: () => ipcRenderer.invoke(IL.getState),
  lookup: (code) => ipcRenderer.invoke(IL.lookup, code),
  clearLog: () => ipcRenderer.invoke(IL.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: IlState): void => cb(s)
    ipcRenderer.on(IL.event, handler)
    return () => ipcRenderer.removeListener(IL.event, handler)
  }
}
safeExpose('invitelookup', invitelookup)

// ------------------------------------------- Internet Status Checker module bridge
const netstatus: NsApi = {
  getState: () => ipcRenderer.invoke(NS.getState),
  ping: (target) => ipcRenderer.invoke(NS.ping, target),
  clearLog: () => ipcRenderer.invoke(NS.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: NsState): void => cb(s)
    ipcRenderer.on(NS.event, handler)
    return () => ipcRenderer.removeListener(NS.event, handler)
  }
}
safeExpose('netstatus', netstatus)

// ------------------------------------------- Payment Info module bridge
const payments: PayApi = {
  getState: () => ipcRenderer.invoke(PAY.getState),
  setConfig: (patch) => ipcRenderer.invoke(PAY.setConfig, patch),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PayState): void => cb(s)
    ipcRenderer.on(PAY.event, handler)
    return () => ipcRenderer.removeListener(PAY.event, handler)
  }
}
safeExpose('payments', payments)

// ------------------------------------------- Scam Detector module bridge
const scamdetector: SdApi = {
  getState: () => ipcRenderer.invoke(SD.getState),
  setAccount: (id) => ipcRenderer.invoke(SD.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(SD.setConfig, patch),
  connect: () => ipcRenderer.invoke(SD.connect),
  disconnect: () => ipcRenderer.invoke(SD.disconnect),
  clearIncidents: () => ipcRenderer.invoke(SD.clearIncidents),
  clearLog: () => ipcRenderer.invoke(SD.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SdState): void => cb(s)
    ipcRenderer.on(SD.event, handler)
    return () => ipcRenderer.removeListener(SD.event, handler)
  }
}
safeExpose('scamdetector', scamdetector)

// ------------------------------------------- Status Tracker module bridge
const statustracker: StApi = {
  getState: () => ipcRenderer.invoke(ST.getState),
  setAccount: (id) => ipcRenderer.invoke(ST.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(ST.setConfig, patch),
  connect: () => ipcRenderer.invoke(ST.connect),
  disconnect: () => ipcRenderer.invoke(ST.disconnect),
  addTarget: (userId) => ipcRenderer.invoke(ST.addTarget, userId),
  removeTarget: (userId) => ipcRenderer.invoke(ST.removeTarget, userId),
  test: () => ipcRenderer.invoke(ST.test),
  clearLog: () => ipcRenderer.invoke(ST.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: StState): void => cb(s)
    ipcRenderer.on(ST.event, handler)
    return () => ipcRenderer.removeListener(ST.event, handler)
  }
}
safeExpose('statustracker', statustracker)

// ------------------------------------------- Profile Tracker module bridge
const profiletracker: PtApi = {
  getState: () => ipcRenderer.invoke(PT.getState),
  setAccount: (id) => ipcRenderer.invoke(PT.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(PT.setConfig, patch),
  connect: () => ipcRenderer.invoke(PT.connect),
  disconnect: () => ipcRenderer.invoke(PT.disconnect),
  addTarget: (userId) => ipcRenderer.invoke(PT.addTarget, userId),
  removeTarget: (userId) => ipcRenderer.invoke(PT.removeTarget, userId),
  reveal: () => ipcRenderer.invoke(PT.reveal),
  clearLog: () => ipcRenderer.invoke(PT.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PtState): void => cb(s)
    ipcRenderer.on(PT.event, handler)
    return () => ipcRenderer.removeListener(PT.event, handler)
  }
}
safeExpose('profiletracker', profiletracker)

// ------------------------------------------- Server Message Logger module bridge
const msglogger: MlApi = {
  getState: () => ipcRenderer.invoke(ML.getState),
  setAccount: (id) => ipcRenderer.invoke(ML.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(ML.setConfig, patch),
  connect: () => ipcRenderer.invoke(ML.connect),
  disconnect: () => ipcRenderer.invoke(ML.disconnect),
  addServer: (serverId) => ipcRenderer.invoke(ML.addServer, serverId),
  removeServer: (serverId) => ipcRenderer.invoke(ML.removeServer, serverId),
  test: () => ipcRenderer.invoke(ML.test),
  clearLog: () => ipcRenderer.invoke(ML.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: MlState): void => cb(s)
    ipcRenderer.on(ML.event, handler)
    return () => ipcRenderer.removeListener(ML.event, handler)
  }
}
safeExpose('msglogger', msglogger)

// ------------------------------------------- Speedtest module bridge
const speedtest: SpdApi = {
  getState: () => ipcRenderer.invoke(SPD.getState),
  run: () => ipcRenderer.invoke(SPD.run),
  cancel: () => ipcRenderer.invoke(SPD.cancel),
  clearLog: () => ipcRenderer.invoke(SPD.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SpdState): void => cb(s)
    ipcRenderer.on(SPD.event, handler)
    return () => ipcRenderer.removeListener(SPD.event, handler)
  }
}
safeExpose('speedtest', speedtest)

// ------------------------------------------- Honeypot module bridge
const honeypot: HpApi = {
  getState: () => ipcRenderer.invoke(HP.getState),
  setAccount: (id) => ipcRenderer.invoke(HP.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(HP.setConfig, patch),
  connect: () => ipcRenderer.invoke(HP.connect),
  disconnect: () => ipcRenderer.invoke(HP.disconnect),
  addChannel: (channelId) => ipcRenderer.invoke(HP.addChannel, channelId),
  removeChannel: (channelId) => ipcRenderer.invoke(HP.removeChannel, channelId),
  test: () => ipcRenderer.invoke(HP.test),
  clearIncidents: () => ipcRenderer.invoke(HP.clearIncidents),
  clearLog: () => ipcRenderer.invoke(HP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: HpState): void => cb(s)
    ipcRenderer.on(HP.event, handler)
    return () => ipcRenderer.removeListener(HP.event, handler)
  }
}
safeExpose('honeypot', honeypot)

// ------------------------------------------- Transfer Bans module bridge
const transferbans: TbApi = {
  getState: () => ipcRenderer.invoke(TB.getState),
  setAccount: (id) => ipcRenderer.invoke(TB.setAccount, id),
  connect: () => ipcRenderer.invoke(TB.connect),
  disconnect: () => ipcRenderer.invoke(TB.disconnect),
  refresh: () => ipcRenderer.invoke(TB.refresh),
  transfer: (sourceId, targetId) => ipcRenderer.invoke(TB.transfer, sourceId, targetId),
  cancel: () => ipcRenderer.invoke(TB.cancel),
  clearLog: () => ipcRenderer.invoke(TB.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TbState): void => cb(s)
    ipcRenderer.on(TB.event, handler)
    return () => ipcRenderer.removeListener(TB.event, handler)
  }
}
safeExpose('transferbans', transferbans)

// ------------------------------------------- User Activity Tracker module bridge
const useractivity: UatApi = {
  getState: () => ipcRenderer.invoke(UAT.getState),
  setAccount: (id) => ipcRenderer.invoke(UAT.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(UAT.setConfig, patch),
  connect: () => ipcRenderer.invoke(UAT.connect),
  disconnect: () => ipcRenderer.invoke(UAT.disconnect),
  addTarget: (userId) => ipcRenderer.invoke(UAT.addTarget, userId),
  removeTarget: (userId) => ipcRenderer.invoke(UAT.removeTarget, userId),
  test: () => ipcRenderer.invoke(UAT.test),
  clearFeed: () => ipcRenderer.invoke(UAT.clearFeed),
  clearLog: () => ipcRenderer.invoke(UAT.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: UatState): void => cb(s)
    ipcRenderer.on(UAT.event, handler)
    return () => ipcRenderer.removeListener(UAT.event, handler)
  }
}
safeExpose('useractivity', useractivity)

// ------------------------------------------- Server Activity Viewer module bridge
const serveractivity: SavApi = {
  getState: () => ipcRenderer.invoke(SAV.getState),
  setAccount: (id) => ipcRenderer.invoke(SAV.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(SAV.setConfig, patch),
  connect: () => ipcRenderer.invoke(SAV.connect),
  disconnect: () => ipcRenderer.invoke(SAV.disconnect),
  refresh: () => ipcRenderer.invoke(SAV.refresh),
  test: () => ipcRenderer.invoke(SAV.test),
  clearFeed: () => ipcRenderer.invoke(SAV.clearFeed),
  clearLog: () => ipcRenderer.invoke(SAV.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SavState): void => cb(s)
    ipcRenderer.on(SAV.event, handler)
    return () => ipcRenderer.removeListener(SAV.event, handler)
  }
}
safeExpose('serveractivity', serveractivity)

const serveranalytics: SanApi = {
  getState: () => ipcRenderer.invoke(SAN.getState),
  setAccount: (id) => ipcRenderer.invoke(SAN.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(SAN.setConfig, patch),
  connect: () => ipcRenderer.invoke(SAN.connect),
  disconnect: () => ipcRenderer.invoke(SAN.disconnect),
  refresh: () => ipcRenderer.invoke(SAN.refresh),
  analyze: (guildId) => ipcRenderer.invoke(SAN.analyze, guildId),
  clearLog: () => ipcRenderer.invoke(SAN.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SanState): void => cb(s)
    ipcRenderer.on(SAN.event, handler)
    return () => ipcRenderer.removeListener(SAN.event, handler)
  }
}
safeExpose('serveranalytics', serveranalytics)

// ------------------------------------------- Reaction Logger module bridge
const reactlogger: RlApi = {
  getState: () => ipcRenderer.invoke(RL.getState),
  setAccount: (id) => ipcRenderer.invoke(RL.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(RL.setConfig, patch),
  connect: () => ipcRenderer.invoke(RL.connect),
  disconnect: () => ipcRenderer.invoke(RL.disconnect),
  addChannel: (channelId) => ipcRenderer.invoke(RL.addChannel, channelId),
  removeChannel: (channelId) => ipcRenderer.invoke(RL.removeChannel, channelId),
  test: () => ipcRenderer.invoke(RL.test),
  clearFeed: () => ipcRenderer.invoke(RL.clearFeed),
  clearLog: () => ipcRenderer.invoke(RL.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: RlState): void => cb(s)
    ipcRenderer.on(RL.event, handler)
    return () => ipcRenderer.removeListener(RL.event, handler)
  }
}
safeExpose('reactlogger', reactlogger)

const selfbot: SbApi = {
  getState: () => ipcRenderer.invoke(SB.getState),
  setEnabled: (id, accountId, on) => ipcRenderer.invoke(SB.setEnabled, id, accountId, on),
  setActive: (accountId) => ipcRenderer.invoke(SB.setActive, accountId),
  login: () => ipcRenderer.invoke(SB.login),
  logout: () => ipcRenderer.invoke(SB.logout),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SbState): void => cb(s)
    ipcRenderer.on(SB.event, handler)
    return () => ipcRenderer.removeListener(SB.event, handler)
  }
}
safeExpose('selfbot', selfbot)

// ------------------------------------------- Timed Status module bridge
const timedstatus: TstApi = {
  getState: () => ipcRenderer.invoke(TST.getState),
  setAccount: (id) => ipcRenderer.invoke(TST.setAccount, id),
  setConfig: (patch) => ipcRenderer.invoke(TST.setConfig, patch),
  connect: () => ipcRenderer.invoke(TST.connect),
  disconnect: () => ipcRenderer.invoke(TST.disconnect),
  addRule: (rule) => ipcRenderer.invoke(TST.addRule, rule),
  removeRule: (id) => ipcRenderer.invoke(TST.removeRule, id),
  clearLog: () => ipcRenderer.invoke(TST.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TstState): void => cb(s)
    ipcRenderer.on(TST.event, handler)
    return () => ipcRenderer.removeListener(TST.event, handler)
  }
}
safeExpose('timedstatus', timedstatus)

// ------------------------------------------- Typing Simulator module bridge
const typingsim: TypApi = {
  getState: () => ipcRenderer.invoke(TYP.getState),
  setAccount: (id) => ipcRenderer.invoke(TYP.setAccount, id),
  connect: () => ipcRenderer.invoke(TYP.connect),
  disconnect: () => ipcRenderer.invoke(TYP.disconnect),
  start: (channelId, seconds) => ipcRenderer.invoke(TYP.start, channelId, seconds),
  stop: () => ipcRenderer.invoke(TYP.stop),
  clearLog: () => ipcRenderer.invoke(TYP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TypState): void => cb(s)
    ipcRenderer.on(TYP.event, handler)
    return () => ipcRenderer.removeListener(TYP.event, handler)
  }
}
safeExpose('typingsim', typingsim)

// ------------------------------------------- Random Nickname module bridge
const randomnick: RnApi = {
  getState: () => ipcRenderer.invoke(RN.getState),
  setAccount: (id) => ipcRenderer.invoke(RN.setAccount, id),
  connect: () => ipcRenderer.invoke(RN.connect),
  disconnect: () => ipcRenderer.invoke(RN.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(RN.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(RN.setConfig, patch),
  rollNow: () => ipcRenderer.invoke(RN.rollNow),
  clearLog: () => ipcRenderer.invoke(RN.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: RnState): void => cb(s)
    ipcRenderer.on(RN.event, handler)
    return () => ipcRenderer.removeListener(RN.event, handler)
  }
}
safeExpose('randomnick', randomnick)

// ------------------------------------------- Auto Delete module bridge
const autodelete: AdApi = {
  getState: () => ipcRenderer.invoke(AD.getState),
  setAccount: (id) => ipcRenderer.invoke(AD.setAccount, id),
  connect: () => ipcRenderer.invoke(AD.connect),
  disconnect: () => ipcRenderer.invoke(AD.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(AD.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(AD.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(AD.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: AdState): void => cb(s)
    ipcRenderer.on(AD.event, handler)
    return () => ipcRenderer.removeListener(AD.event, handler)
  }
}
safeExpose('autodelete', autodelete)

const pingread: PaApi = {
  getState: () => ipcRenderer.invoke(PA.getState),
  setAccount: (id) => ipcRenderer.invoke(PA.setAccount, id),
  connect: () => ipcRenderer.invoke(PA.connect),
  disconnect: () => ipcRenderer.invoke(PA.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(PA.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(PA.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(PA.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PaState): void => cb(s)
    ipcRenderer.on(PA.event, handler)
    return () => ipcRenderer.removeListener(PA.event, handler)
  }
}
safeExpose('pingread', pingread)

const autoresponder: ArpApi = {
  getState: () => ipcRenderer.invoke(ARP.getState),
  setAccount: (id) => ipcRenderer.invoke(ARP.setAccount, id),
  connect: () => ipcRenderer.invoke(ARP.connect),
  disconnect: () => ipcRenderer.invoke(ARP.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(ARP.setEnabled, on),
  setGlobals: (patch) => ipcRenderer.invoke(ARP.setGlobals, patch),
  saveRule: (rule) => ipcRenderer.invoke(ARP.saveRule, rule),
  deleteRule: (id) => ipcRenderer.invoke(ARP.deleteRule, id),
  toggleRule: (id) => ipcRenderer.invoke(ARP.toggleRule, id),
  clearStats: () => ipcRenderer.invoke(ARP.clearStats),
  clearLog: () => ipcRenderer.invoke(ARP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: ArpState): void => cb(s)
    ipcRenderer.on(ARP.event, handler)
    return () => ipcRenderer.removeListener(ARP.event, handler)
  }
}
safeExpose('autoresponder', autoresponder)

const dmpurge: DpApi = {
  getState: () => ipcRenderer.invoke(DP.getState),
  setAccount: (id) => ipcRenderer.invoke(DP.setAccount, id),
  connect: () => ipcRenderer.invoke(DP.connect),
  disconnect: () => ipcRenderer.invoke(DP.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(DP.setConfig, patch),
  purge: () => ipcRenderer.invoke(DP.purge),
  stop: () => ipcRenderer.invoke(DP.stop),
  clearLog: () => ipcRenderer.invoke(DP.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: DpState): void => cb(s)
    ipcRenderer.on(DP.event, handler)
    return () => ipcRenderer.removeListener(DP.event, handler)
  }
}
safeExpose('dmpurge', dmpurge)

const privacysweep: PsApi = {
  getState: () => ipcRenderer.invoke(PS.getState),
  setAccount: (id) => ipcRenderer.invoke(PS.setAccount, id),
  connect: () => ipcRenderer.invoke(PS.connect),
  disconnect: () => ipcRenderer.invoke(PS.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(PS.setConfig, patch),
  scan: () => ipcRenderer.invoke(PS.scan),
  stop: () => ipcRenderer.invoke(PS.stop),
  deleteOne: (channelId, messageId) => ipcRenderer.invoke(PS.deleteOne, channelId, messageId),
  deleteAll: () => ipcRenderer.invoke(PS.deleteAll),
  clearFindings: () => ipcRenderer.invoke(PS.clearFindings),
  clearLog: () => ipcRenderer.invoke(PS.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: PsState): void => cb(s)
    ipcRenderer.on(PS.event, handler)
    return () => ipcRenderer.removeListener(PS.event, handler)
  }
}
safeExpose('privacysweep', privacysweep)

const ticketreply: TrApi = {
  getState: () => ipcRenderer.invoke(TR.getState),
  setAccount: (id) => ipcRenderer.invoke(TR.setAccount, id),
  connect: () => ipcRenderer.invoke(TR.connect),
  disconnect: () => ipcRenderer.invoke(TR.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(TR.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(TR.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(TR.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: TrState): void => cb(s)
    ipcRenderer.on(TR.event, handler)
    return () => ipcRenderer.removeListener(TR.event, handler)
  }
}
safeExpose('ticketreply', ticketreply)

const sessionguard: SgApi = {
  getState: () => ipcRenderer.invoke(SG.getState),
  setAccount: (id) => ipcRenderer.invoke(SG.setAccount, id),
  connect: () => ipcRenderer.invoke(SG.connect),
  disconnect: () => ipcRenderer.invoke(SG.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(SG.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(SG.setConfig, patch),
  listSessions: () => ipcRenderer.invoke(SG.listSessions),
  trust: (hash) => ipcRenderer.invoke(SG.trust, hash),
  untrust: (hash) => ipcRenderer.invoke(SG.untrust, hash),
  trustAll: () => ipcRenderer.invoke(SG.trustAll),
  untrustAll: () => ipcRenderer.invoke(SG.untrustAll),
  submitMfa: (code) => ipcRenderer.invoke(SG.submitMfa, code),
  clearHistory: () => ipcRenderer.invoke(SG.clearHistory),
  clearLog: () => ipcRenderer.invoke(SG.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SgState): void => cb(s)
    ipcRenderer.on(SG.event, handler)
    return () => ipcRenderer.removeListener(SG.event, handler)
  }
}
safeExpose('sessionguard', sessionguard)

const valorant: VlApi = {
  fetch: (category, query) => ipcRenderer.invoke(VL.fetch, category, query)
}
safeExpose('valorant', valorant)

const steamkey: SkrApi = {
  getState: () => ipcRenderer.invoke(SKR.getState),
  setAccount: (id) => ipcRenderer.invoke(SKR.setAccount, id),
  connect: () => ipcRenderer.invoke(SKR.connect),
  disconnect: () => ipcRenderer.invoke(SKR.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(SKR.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(SKR.setConfig, patch),
  setCookies: (sessionid, steamLoginSecure) => ipcRenderer.invoke(SKR.setCookies, sessionid, steamLoginSecure),
  clearCookies: () => ipcRenderer.invoke(SKR.clearCookies),
  clearSeen: () => ipcRenderer.invoke(SKR.clearSeen),
  clearLog: () => ipcRenderer.invoke(SKR.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SkrState): void => cb(s)
    ipcRenderer.on(SKR.event, handler)
    return () => ipcRenderer.removeListener(SKR.event, handler)
  }
}
safeExpose('steamkey', steamkey)

const uwufarm: UwApi = {
  getState: () => ipcRenderer.invoke(UW.getState),
  setAccount: (id) => ipcRenderer.invoke(UW.setAccount, id),
  connect: () => ipcRenderer.invoke(UW.connect),
  disconnect: () => ipcRenderer.invoke(UW.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(UW.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(UW.setConfig, patch),
  resume: () => ipcRenderer.invoke(UW.resume),
  clearLog: () => ipcRenderer.invoke(UW.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: UwState): void => cb(s)
    ipcRenderer.on(UW.event, handler)
    return () => ipcRenderer.removeListener(UW.event, handler)
  }
}
safeExpose('uwufarm', uwufarm)

const guildclone: GcApi = {
  getState: () => ipcRenderer.invoke(GC.getState),
  setAccount: (id) => ipcRenderer.invoke(GC.setAccount, id),
  connect: () => ipcRenderer.invoke(GC.connect),
  disconnect: () => ipcRenderer.invoke(GC.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(GC.setConfig, patch),
  run: () => ipcRenderer.invoke(GC.run),
  stop: () => ipcRenderer.invoke(GC.stop),
  clearLog: () => ipcRenderer.invoke(GC.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GcState): void => cb(s)
    ipcRenderer.on(GC.event, handler)
    return () => ipcRenderer.removeListener(GC.event, handler)
  }
}
safeExpose('guildclone', guildclone)

const dump: DuApi = {
  getState: () => ipcRenderer.invoke(DU.getState),
  setAccount: (id) => ipcRenderer.invoke(DU.setAccount, id),
  connect: () => ipcRenderer.invoke(DU.connect),
  disconnect: () => ipcRenderer.invoke(DU.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(DU.setConfig, patch),
  run: () => ipcRenderer.invoke(DU.run),
  stop: () => ipcRenderer.invoke(DU.stop),
  openFolder: () => ipcRenderer.invoke(DU.openFolder),
  clearLog: () => ipcRenderer.invoke(DU.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: DuState): void => cb(s)
    ipcRenderer.on(DU.event, handler)
    return () => ipcRenderer.removeListener(DU.event, handler)
  }
}
safeExpose('dump', dump)

const idcollector: IdcApi = {
  getState: () => ipcRenderer.invoke(IDC.getState),
  setAccount: (id) => ipcRenderer.invoke(IDC.setAccount, id),
  connect: () => ipcRenderer.invoke(IDC.connect),
  disconnect: () => ipcRenderer.invoke(IDC.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(IDC.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(IDC.setConfig, patch),
  export: () => ipcRenderer.invoke(IDC.export),
  openFolder: () => ipcRenderer.invoke(IDC.openFolder),
  reset: () => ipcRenderer.invoke(IDC.reset),
  clearLog: () => ipcRenderer.invoke(IDC.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: IdcState): void => cb(s)
    ipcRenderer.on(IDC.event, handler)
    return () => ipcRenderer.removeListener(IDC.event, handler)
  }
}
safeExpose('idcollector', idcollector)

const giveaway: GwApi = {
  getState: () => ipcRenderer.invoke(GW.getState),
  setAccount: (id) => ipcRenderer.invoke(GW.setAccount, id),
  connect: () => ipcRenderer.invoke(GW.connect),
  disconnect: () => ipcRenderer.invoke(GW.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(GW.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(GW.setConfig, patch),
  reset: () => ipcRenderer.invoke(GW.reset),
  clearLog: () => ipcRenderer.invoke(GW.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: GwState): void => cb(s)
    ipcRenderer.on(GW.event, handler)
    return () => ipcRenderer.removeListener(GW.event, handler)
  }
}
safeExpose('giveaway', giveaway)

const cmdrunner: CrApi = {
  getState: () => ipcRenderer.invoke(CR.getState),
  setAccount: (id) => ipcRenderer.invoke(CR.setAccount, id),
  connect: () => ipcRenderer.invoke(CR.connect),
  disconnect: () => ipcRenderer.invoke(CR.disconnect),
  setEnabled: (on) => ipcRenderer.invoke(CR.setEnabled, on),
  setConfig: (patch) => ipcRenderer.invoke(CR.setConfig, patch),
  clearLog: () => ipcRenderer.invoke(CR.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: CrState): void => cb(s)
    ipcRenderer.on(CR.event, handler)
    return () => ipcRenderer.removeListener(CR.event, handler)
  }
}
safeExpose('cmdrunner', cmdrunner)

const cmdlib: ClibApi = {
  getState: () => ipcRenderer.invoke(CLIB.getState),
  setAccount: (id) => ipcRenderer.invoke(CLIB.setAccount, id),
  connect: () => ipcRenderer.invoke(CLIB.connect),
  disconnect: () => ipcRenderer.invoke(CLIB.disconnect),
  setCollecting: (on) => ipcRenderer.invoke(CLIB.setCollecting, on),
  setConfig: (patch) => ipcRenderer.invoke(CLIB.setConfig, patch),
  add: (input) => ipcRenderer.invoke(CLIB.add, input),
  update: (id, patch) => ipcRenderer.invoke(CLIB.update, id, patch),
  remove: (id) => ipcRenderer.invoke(CLIB.remove, id),
  clearAll: () => ipcRenderer.invoke(CLIB.clearAll),
  export: () => ipcRenderer.invoke(CLIB.export),
  openFolder: () => ipcRenderer.invoke(CLIB.openFolder),
  clearLog: () => ipcRenderer.invoke(CLIB.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: ClibState): void => cb(s)
    ipcRenderer.on(CLIB.event, handler)
    return () => ipcRenderer.removeListener(CLIB.event, handler)
  }
}
safeExpose('cmdlib', cmdlib)

const msgwiper: MwApi = {
  getState: () => ipcRenderer.invoke(MW.getState),
  setAccount: (id) => ipcRenderer.invoke(MW.setAccount, id),
  connect: () => ipcRenderer.invoke(MW.connect),
  disconnect: () => ipcRenderer.invoke(MW.disconnect),
  setConfig: (patch) => ipcRenderer.invoke(MW.setConfig, patch),
  run: (confirmed) => ipcRenderer.invoke(MW.run, confirmed),
  stop: () => ipcRenderer.invoke(MW.stop),
  clearLog: () => ipcRenderer.invoke(MW.clearLog),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: MwState): void => cb(s)
    ipcRenderer.on(MW.event, handler)
    return () => ipcRenderer.removeListener(MW.event, handler)
  }
}
safeExpose('msgwiper', msgwiper)

// ------------------------------------------- Discord Checker module bridge
const checker: CkApi = {
  getState: () => ipcRenderer.invoke(CK.getState),
  start: (opts) => ipcRenderer.invoke(CK.start, opts),
  stop: () => ipcRenderer.invoke(CK.stop),
  clear: () => ipcRenderer.invoke(CK.clear),
  setProxies: (text) => ipcRenderer.invoke(CK.setProxies, text),
  exportAvailable: () => ipcRenderer.invoke(CK.exportAvailable),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: CkState): void => cb(s)
    ipcRenderer.on(CK.event, handler)
    return () => ipcRenderer.removeListener(CK.event, handler)
  }
}
safeExpose('checker', checker)

// ---------------------------------------- Token Onliner module bridge (token)
const onliner: OnApi = {
  getState: () => ipcRenderer.invoke(ON.getState),
  addTokens: (text) => ipcRenderer.invoke(ON.addTokens, text),
  removeAccount: (id) => ipcRenderer.invoke(ON.removeAccount, id),
  setProfile: (profile) => ipcRenderer.invoke(ON.setProfile, profile),
  pickAvatars: () => ipcRenderer.invoke(ON.pickAvatars),
  start: () => ipcRenderer.invoke(ON.start),
  stop: () => ipcRenderer.invoke(ON.stop),
  applyAll: () => ipcRenderer.invoke(ON.applyAll),
  clearLogs: () => ipcRenderer.invoke(ON.clearLogs),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: OnState): void => cb(s)
    ipcRenderer.on(ON.event, handler)
    return () => ipcRenderer.removeListener(ON.event, handler)
  }
}
safeExpose('onliner', onliner)

// ------------------------------------------ Quick Messages module bridge
const quickmsg: QmApi = {
  getState: () => ipcRenderer.invoke(QM.getState),
  save: (msg) => ipcRenderer.invoke(QM.save, msg),
  remove: (id) => ipcRenderer.invoke(QM.remove, id),
  bumpUse: (id) => ipcRenderer.invoke(QM.bumpUse, id),
  importMessages: (list) => ipcRenderer.invoke(QM.importMessages, list),
  exportAll: () => ipcRenderer.invoke(QM.exportAll),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: QmState): void => cb(s)
    ipcRenderer.on(QM.event, handler)
    return () => ipcRenderer.removeListener(QM.event, handler)
  }
}
safeExpose('quickmsg', quickmsg)

// --------------------------------------------- Embed Studio module bridge
const embed: EsApi = {
  getTemplates: () => ipcRenderer.invoke(ES.getTemplates),
  saveTemplate: (name, data) => ipcRenderer.invoke(ES.saveTemplate, name, data),
  deleteTemplate: (id) => ipcRenderer.invoke(ES.deleteTemplate, id),
  send: (webhookUrl, data) => ipcRenderer.invoke(ES.send, webhookUrl, data),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, list: EmbedTemplate[]): void => cb(list)
    ipcRenderer.on(ES.event, handler)
    return () => ipcRenderer.removeListener(ES.event, handler)
  }
}
safeExpose('embed', embed)

// ---------------------------------------- Multi-Profile Workspace bridge
const workspaces: WsApi = {
  getProfiles: () => ipcRenderer.invoke(WS.getProfiles),
  saveProfile: (name, emoji, settings) => ipcRenderer.invoke(WS.saveProfile, name, emoji, settings),
  updateProfile: (id, settings) => ipcRenderer.invoke(WS.updateProfile, id, settings),
  deleteProfile: (id) => ipcRenderer.invoke(WS.deleteProfile, id),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, list: WsProfile[]): void => cb(list)
    ipcRenderer.on(WS.event, handler)
    return () => ipcRenderer.removeListener(WS.event, handler)
  }
}
safeExpose('workspaces', workspaces)

// ------------------------------------------- Theme Workshop module bridge
const themes: ThApi = {
  getState: () => ipcRenderer.invoke(TH.getState),
  save: (name, vars) => ipcRenderer.invoke(TH.save, name, vars),
  update: (id, name, vars) => ipcRenderer.invoke(TH.update, id, name, vars),
  remove: (id) => ipcRenderer.invoke(TH.remove, id),
  setActive: (id) => ipcRenderer.invoke(TH.setActive, id),
  importThemes: (list) => ipcRenderer.invoke(TH.importThemes, list),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: ThState): void => cb(s)
    ipcRenderer.on(TH.event, handler)
    return () => ipcRenderer.removeListener(TH.event, handler)
  }
}
safeExpose('themes', themes)

// ----------------------------------------- Local Message Archive bridge
const archive: MaApi = {
  pickFolder: () => ipcRenderer.invoke(MA.pickFolder),
  index: (folder) => ipcRenderer.invoke(MA.index, folder),
  search: (opts) => ipcRenderer.invoke(MA.search, opts),
  clear: () => ipcRenderer.invoke(MA.clear)
}
safeExpose('archive', archive)

// ---------------------------------------------- Server Studio module bridge
const serverstudio: SkApi = {
  getState: () => ipcRenderer.invoke(SK.getState),
  connect: (mode, token) => ipcRenderer.invoke(SK.connect, mode, token),
  editRole: (roleId, patch) => ipcRenderer.invoke(SK.editRole, roleId, patch),
  editChannel: (channelId, patch) => ipcRenderer.invoke(SK.editChannel, channelId, patch),
  setMemberNick: (userId, nick) => ipcRenderer.invoke(SK.setMemberNick, userId, nick),
  addMemberRole: (userId, roleId) => ipcRenderer.invoke(SK.addMemberRole, userId, roleId),
  removeMemberRole: (userId, roleId) => ipcRenderer.invoke(SK.removeMemberRole, userId, roleId),
  connectSaved: (id) => ipcRenderer.invoke(SK.connectSaved, id),
  saveToken: (label, mode, token) => ipcRenderer.invoke(SK.saveToken, label, mode, token),
  removeToken: (id) => ipcRenderer.invoke(SK.removeToken, id),
  disconnect: () => ipcRenderer.invoke(SK.disconnect),
  selectGuild: (guildId) => ipcRenderer.invoke(SK.selectGuild, guildId),
  refresh: () => ipcRenderer.invoke(SK.refresh),
  createRole: (role) => ipcRenderer.invoke(SK.createRole, role),
  deleteRole: (roleId) => ipcRenderer.invoke(SK.deleteRole, roleId),
  createChannel: (channel) => ipcRenderer.invoke(SK.createChannel, channel),
  deleteChannel: (channelId) => ipcRenderer.invoke(SK.deleteChannel, channelId),
  setOverwrite: (ow) => ipcRenderer.invoke(SK.setOverwrite, ow),
  exportBlueprint: () => ipcRenderer.invoke(SK.exportBlueprint),
  applyBlueprint: (bp) => ipcRenderer.invoke(SK.applyBlueprint, bp),
  listWebhooks: () => ipcRenderer.invoke(SK.listWebhooks),
  createWebhook: (channelId, name) => ipcRenderer.invoke(SK.createWebhook, channelId, name),
  deleteWebhook: (webhookId) => ipcRenderer.invoke(SK.deleteWebhook, webhookId),
  sendWebhook: (url, content, username) => ipcRenderer.invoke(SK.sendWebhook, url, content, username),
  listEmojis: () => ipcRenderer.invoke(SK.listEmojis),
  createEmoji: (name, imageDataUri) => ipcRenderer.invoke(SK.createEmoji, name, imageDataUri),
  deleteEmoji: (emojiId) => ipcRenderer.invoke(SK.deleteEmoji, emojiId),
  renameEmoji: (emojiId, name) => ipcRenderer.invoke(SK.renameEmoji, emojiId, name),
  emojiSlots: () => ipcRenderer.invoke(SK.emojiSlots),
  exportEmojis: () => ipcRenderer.invoke(SK.exportEmojis),
  listGuildEmojis: (guildId) => ipcRenderer.invoke(SK.listGuildEmojis, guildId),
  copyEmoji: (id, animated, name) => ipcRenderer.invoke(SK.copyEmoji, id, animated, name),
  guildSecurity: () => ipcRenderer.invoke(SK.guildSecurity),
  saveAuditReport: (markdown) => ipcRenderer.invoke(SK.saveAuditReport, markdown),
  listBans: () => ipcRenderer.invoke(SK.listBans),
  unbanMember: (userId, reason) => ipcRenderer.invoke(SK.unbanMember, userId, reason),
  listAuditLog: (actionType, before) => ipcRenderer.invoke(SK.listAuditLog, actionType, before),
  listMembers: (query) => ipcRenderer.invoke(SK.listMembers, query),
  kickMember: (userId, reason) => ipcRenderer.invoke(SK.kickMember, userId, reason),
  banMember: (userId, deleteDays, reason) => ipcRenderer.invoke(SK.banMember, userId, deleteDays, reason),
  timeoutMember: (userId, minutes, reason) => ipcRenderer.invoke(SK.timeoutMember, userId, minutes, reason),
  listEvents: () => ipcRenderer.invoke(SK.listEvents),
  createEvent: (ev) => ipcRenderer.invoke(SK.createEvent, ev),
  deleteEvent: (eventId) => ipcRenderer.invoke(SK.deleteEvent, eventId),
  getWelcome: () => ipcRenderer.invoke(SK.getWelcome),
  setWelcome: (w) => ipcRenderer.invoke(SK.setWelcome, w),
  getOnboarding: () => ipcRenderer.invoke(SK.getOnboarding),
  setOnboarding: (o) => ipcRenderer.invoke(SK.setOnboarding, o),
  onEvent: (cb) => {
    const handler = (_e: IpcRendererEvent, s: SkState): void => cb(s)
    ipcRenderer.on(SK.event, handler)
    return () => ipcRenderer.removeListener(SK.event, handler)
  }
}
safeExpose('serverstudio', serverstudio)
