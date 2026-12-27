import type { ReactNode } from 'react'
import { useCallback, useEffect } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { VaultProblem } from '@shared/ipc'
import { appNotify } from '../lib/appNotify'
import { useApp } from '../lib/store'
import { TitleBar } from './TitleBar'
import { Sidebar } from './Sidebar'
import { YandereFX } from './YandereFX'
import { BillionFX } from './BillionFX'
import { Secret500kFX } from './Secret500kFX'
import { ThemeAmbient } from './ThemeAmbient'
import { FestiveFX } from './FestiveFX'
import { SecretEvents } from './SecretEvents'
import { CommandPalette } from './CommandPalette'
import { UpdateBanner } from './UpdateBanner'
import { ToastHub } from './ToastHub'
import { WhatsNew } from './WhatsNew'
import { ComingSoon } from './ComingSoon'
import { Dashboard } from '../pages/Dashboard'
import { SettingsPage } from '../pages/Settings'
import { ModulePlaceholder } from '../pages/ModulePlaceholder'
import { MODULE_BY_ID } from '@shared/modules'
import { TrackerApp } from '../../../modules/tracker/renderer/TrackerApp'
import { ActivityApp } from '../../../modules/activity/renderer/ActivityApp'
import { FakeGames } from '../pages/FakeGames'
import { QuestFarm } from '../pages/QuestFarm'
import { AutoBump } from '../pages/AutoBump'
import { Badges } from '../pages/Badges'
import { TwitchNotif } from '../pages/TwitchNotif'
import { DbSearch } from '../pages/DbSearch'
import { Greeter } from '../pages/Greeter'
import { ServerMod } from '../pages/ServerModPage'
import { LinkPage } from '../pages/LinkPage'
import { Checker } from '../pages/Checker'
import { Onliner } from '../pages/Onliner'
import { QuickMsg } from '../pages/QuickMsg'
import { EmbedStudio } from '../pages/EmbedStudio'
import { Workspaces } from '../pages/Workspaces'
import { ThemeWorkshop } from '../pages/ThemeWorkshop'
import { Archive } from '../pages/Archive'
import { ServerStudio } from '../pages/ServerStudio'
import { Tickets } from '../pages/Tickets'
import { Notifications } from '../pages/Notifications'
import { JsonStudio } from '../pages/JsonStudio'
import { ModManager } from '../pages/ModManager'
import { Documentation } from '../pages/Documentation'
import { AboutPage } from '../pages/AboutPage'
import { AccountPage } from '../pages/AccountPage'
import { StatsPage } from '../pages/StatsPage'
import { ServerManager } from '../pages/ServerManager'
import { WebhookStudio } from '../pages/WebhookStudio'
import { Scheduler } from '../pages/Scheduler'
import { FriendManager } from '../pages/FriendManager'
import { BackupCenter } from '../pages/BackupCenter'
import { Presence } from '../pages/Presence'
import { DynValuesPage } from '../pages/DynValuesPage'
import { LyricsPage } from '../pages/LyricsPage'
import { VoiceManager } from '../pages/VoiceManager'
import { WelcomeGuard } from '../pages/WelcomeGuard'
import { AfkPage } from '../pages/AfkPage'
import { GifFavTransferPage } from '../pages/GifFavTransferPage'
import { AutoFriendPage } from '../pages/AutoFriendPage'
import { DmCloserPage } from '../pages/DmCloserPage'
import { FakePingsPage } from '../pages/FakePingsPage'
import { CleanerPage } from '../pages/CleanerPage'
import { AutoReactPage } from '../pages/AutoReactPage'
import { BotCheckerPage } from '../pages/BotCheckerPage'
import { AutoMsgPage } from '../pages/AutoMsgPage'
import { CheckVcPage } from '../pages/CheckVcPage'
import { CryptoTxPage } from '../pages/CryptoTxPage'
import { DmLoggerPage } from '../pages/DmLoggerPage'
import { EmojiCopierPage } from '../pages/EmojiCopierPage'
import { GhostPingPage } from '../pages/GhostPingPage'
import { GifForwardPage } from '../pages/GifForwardPage'
import { GuildTagPage } from '../pages/GuildTagPage'
import { UserSearchPage } from '../pages/UserSearchPage'
import { GetProfilePage } from '../pages/GetProfilePage'
import { InviteLookupPage } from '../pages/InviteLookupPage'
import { NetStatusPage } from '../pages/NetStatusPage'
import { PaymentsPage } from '../pages/PaymentsPage'
import { ScamDetectorPage } from '../pages/ScamDetectorPage'
import { StatusTrackerPage } from '../pages/StatusTrackerPage'
import { ProfileTrackerPage } from '../pages/ProfileTrackerPage'
import { MsgLoggerPage } from '../pages/MsgLoggerPage'
import { SpeedtestPage } from '../pages/SpeedtestPage'
import { HoneypotPage } from '../pages/HoneypotPage'
import { TransferBansPage } from '../pages/TransferBansPage'
import { UserActivityPage } from '../pages/UserActivityPage'
import { ServerActivityPage } from '../pages/ServerActivityPage'
import { ServerAnalyticsPage } from '../pages/ServerAnalyticsPage'
import { ReactLoggerPage } from '../pages/ReactLoggerPage'
import { TimedStatusPage } from '../pages/TimedStatusPage'
import { TypingSimPage } from '../pages/TypingSimPage'
import { RandomNickPage } from '../pages/RandomNickPage'
import { AutoDeletePage } from '../pages/AutoDeletePage'
import { PingReadPage } from '../pages/PingReadPage'
import { AutoResponderPage } from '../pages/AutoResponderPage'
import { DmPurgePage } from '../pages/DmPurgePage'
import { PrivacySweepPage } from '../pages/PrivacySweepPage'
import { TicketReplyPage } from '../pages/TicketReplyPage'
import { SessionGuardPage } from '../pages/SessionGuardPage'
import { ValorantPage } from '../pages/ValorantPage'
import { SteamKeyPage } from '../pages/SteamKeyPage'
import { UwuFarmPage } from '../pages/UwuFarmPage'
import { GuildClonePage } from '../pages/GuildClonePage'
import { DumpPage } from '../pages/DumpPage'
import { IdCollectorPage } from '../pages/IdCollectorPage'
import { GiveawayPage } from '../pages/GiveawayPage'
import { CmdRunnerPage } from '../pages/CmdRunnerPage'
import { CmdLibPage } from '../pages/CmdLibPage'
import { MsgWiperPage } from '../pages/MsgWiperPage'
import { SelfbotPage } from '../pages/SelfbotPage'
import { BotHubPage } from '../pages/BotHubPage'

// Vault problems already shown, so a remount does not repeat them.
const shownVaultProblems = new Set<number>()
// Modules with a file problem: they share one toast, one line each.
const moduleProblems = new Map<string, Set<string>>()

export function Shell(): ReactNode {
  const { route, prevRoute, navigate, t, settings, updateSettings } = useApp()
  const collapsed = settings.sidebarCollapsed
  useEffect(() => {
    const show = (p: VaultProblem): void => {
      if (shownVaultProblems.has(p.id)) return
      shownVaultProblems.add(p.id)
      const isVault = p.vault === 'accounts' || p.vault === 'bots'
      // the phone link never takes its pairing or counters back from a backup
      const text = p.kind !== 'restored' ? p.kind : p.vault === 'link' ? 'restoredLink' : p.copy ? 'restored' : 'restoredMissing'
      const name = t(isVault ? `vault.name.${p.vault}` : `mod.${p.vault}.name`)
      const message = t(`vault.problem.${text}`, { vault: name, file: p.copy ?? '', base: p.base })
      if (!isVault) {
        const lines = moduleProblems.get(name) ?? new Set<string>()
        moduleProblems.set(name, lines.add(t(`file.line.${text}`, { file: p.copy ?? '', base: p.base })))
      }
      const several = [...moduleProblems.values()].reduce((n, lines) => n + lines.size, 0) > 1
      appNotify({
        level: p.kind === 'restored' ? 'warn' : 'error',
        title: t(isVault ? 'vault.problem.title' : 'file.problem.title'),
        message:
          isVault || !several
            ? message
            : [...moduleProblems].map(([mod, lines]) => `${mod} : ${[...lines].join(' · ')}`).join('\n'),
        group: isVault ? undefined : 'file-problems',
        priority: isVault ? 2 : 1,
        ttl: 0
      })
    }
    const off = window.api.vault.onProblem(show)
    void window.api.vault.problems().then((list) => list.forEach(show))
    return off
  }, [t])
  const toggle = useCallback(
    () => updateSettings({ sidebarCollapsed: !collapsed }),
    [collapsed, updateSettings]
  )

  let page: ReactNode
  if (route === 'dashboard') page = <Dashboard />
  else if (route === 'settings') page = <SettingsPage />
  else if (route === 'docs') page = <Documentation />
  else if (route === 'about') page = <AboutPage />
  else if (route === 'account') page = <AccountPage />
  else if (route === 'tracker') page = <TrackerApp />
  else if (route === 'activity') page = <ActivityApp />
  else if (route === 'fakegames') page = <FakeGames />
  else if (route === 'questfarm') page = <QuestFarm />
  else if (route === 'autobump') page = <AutoBump />
  else if (route === 'scheduler') page = <Scheduler />
  else if (route === 'badges') page = <Badges />
  else if (route === 'twitch') page = <TwitchNotif />
  else if (route === 'dbsearch') page = <DbSearch />
  else if (route === 'greeter') page = <Greeter />
  else if (route === 'servermod') page = <ServerMod />
  else if (route === 'link') page = <LinkPage />
  else if (route === 'checker') page = <Checker />
  else if (route === 'onliner') page = <Onliner />
  else if (route === 'stats') page = <StatsPage />
  else if (route === 'quickmsg') page = <QuickMsg />
  else if (route === 'embed') page = <EmbedStudio />
  else if (route === 'webhookstudio') page = <WebhookStudio />
  else if (route === 'workspaces') page = <Workspaces />
  else if (route === 'themes') page = <ThemeWorkshop />
  else if (route === 'archive') page = <Archive />
  else if (route === 'serverstudio') page = <ServerStudio />
  else if (route === 'servermgr') page = <ServerManager />
  else if (route === 'friendmgr') page = <FriendManager />
  else if (route === 'backup') page = <BackupCenter />
  else if (route === 'richpresence') page = <Presence />
  else if (route === 'dynvalues') page = <DynValuesPage />
  else if (route === 'lyrics') page = <LyricsPage />
  else if (route === 'voicemanager') page = <VoiceManager />
  else if (route === 'welcome') page = <WelcomeGuard />
  else if (route === 'afk') page = <AfkPage />
  else if (route === 'giffavtransfer') page = <GifFavTransferPage />
  else if (route === 'autofriend') page = <AutoFriendPage />
  else if (route === 'dmcloser') page = <DmCloserPage />
  else if (route === 'fakepings') page = <FakePingsPage />
  else if (route === 'cleaner') page = <CleanerPage />
  else if (route === 'autoreact') page = <AutoReactPage />
  else if (route === 'botchecker') page = <BotCheckerPage />
  else if (route === 'automsg') page = <AutoMsgPage />
  else if (route === 'checkvc') page = <CheckVcPage />
  else if (route === 'cryptotx') page = <CryptoTxPage />
  else if (route === 'dmlogger') page = <DmLoggerPage />
  else if (route === 'emojicopier') page = <EmojiCopierPage />
  else if (route === 'ghostping') page = <GhostPingPage />
  else if (route === 'gifforward') page = <GifForwardPage />
  else if (route === 'guildtag') page = <GuildTagPage />
  else if (route === 'usersearch') page = <UserSearchPage />
  else if (route === 'getprofile') page = <GetProfilePage />
  else if (route === 'invitelookup') page = <InviteLookupPage />
  else if (route === 'netstatus') page = <NetStatusPage />
  else if (route === 'payments') page = <PaymentsPage />
  else if (route === 'scamdetector') page = <ScamDetectorPage />
  else if (route === 'statustracker') page = <StatusTrackerPage />
  else if (route === 'profiletracker') page = <ProfileTrackerPage />
  else if (route === 'msglogger') page = <MsgLoggerPage />
  else if (route === 'speedtest') page = <SpeedtestPage />
  else if (route === 'honeypot') page = <HoneypotPage />
  else if (route === 'transferbans') page = <TransferBansPage />
  else if (route === 'useractivity') page = <UserActivityPage />
  else if (route === 'serveractivity') page = <ServerActivityPage />
  else if (route === 'serveranalytics') page = <ServerAnalyticsPage />
  else if (route === 'reactlogger') page = <ReactLoggerPage />
  else if (route === 'timedstatus') page = <TimedStatusPage />
  else if (route === 'typingsim') page = <TypingSimPage />
  else if (route === 'randomnick') page = <RandomNickPage />
  else if (route === 'autodelete') page = <AutoDeletePage />
  else if (route === 'pingread') page = <PingReadPage />
  else if (route === 'autoresponder') page = <AutoResponderPage />
  else if (route === 'dmpurge') page = <DmPurgePage />
  else if (route === 'privacysweep') page = <PrivacySweepPage />
  else if (route === 'ticketreply') page = <TicketReplyPage />
  else if (route === 'sessionguard') page = <SessionGuardPage />
  else if (route === 'valorant') page = <ValorantPage />
  else if (route === 'steamkey') page = <SteamKeyPage />
  else if (route === 'uwufarm') page = <UwuFarmPage />
  else if (route === 'guildclone') page = <GuildClonePage />
  else if (route === 'dump') page = <DumpPage />
  else if (route === 'idcollector') page = <IdCollectorPage />
  else if (route === 'giveaway') page = <GiveawayPage />
  else if (route === 'cmdrunner') page = <CmdRunnerPage />
  else if (route === 'cmdlib') page = <CmdLibPage />
  else if (route === 'msgwiper') page = <MsgWiperPage />
  else if (route === 'selfbot') page = <SelfbotPage />
  else if (route === 'bothub') page = <BotHubPage />
  else if (route === 'tickets') page = <Tickets />
  else if (route === 'notifications') page = <Notifications />
  else if (route === 'jsonstudio') page = <JsonStudio />
  else if (route === 'modmanager') page = <ModManager />
  else page = <ModulePlaceholder meta={MODULE_BY_ID[route]} />

  // These modules bring their own full-width layout, so they skip the centered wrapper.
  const bare = route === 'tracker' || route === 'activity'

  // When a module page was opened from the selfbot hub, offer a one-click way
  // back to it (per-account navigation, hub rework Phase 2).
  const showHubBack = !bare && prevRoute === 'selfbot' && route !== 'selfbot'

  return (
    <div className="flex h-full flex-col">
      <YandereFX />
      <BillionFX />
      <Secret500kFX />
      <ThemeAmbient />
      <SecretEvents />
      <CommandPalette />
      <UpdateBanner />
      <ToastHub />
      <WhatsNew />
      <ComingSoon />
      <TitleBar collapsed={collapsed} onToggle={toggle} />
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar collapsed={collapsed} />
        <div className="relative flex min-w-0 flex-1">
          <FestiveFX />
          <main className="relative z-10 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            <div key={route} className={bare ? 'animate-rise px-9 py-8' : 'mx-auto max-w-[1240px] animate-rise px-9 py-8'}>
              {showHubBack && (
                <button
                  onClick={() => navigate('selfbot')}
                  className="btn-ghost mb-4 inline-flex items-center gap-1.5 !px-2.5 !py-1 text-[12px] text-faint hover:text-ink"
                >
                  <ArrowLeft className="size-4" /> {t('sb.backToHub')}
                </button>
              )}
              {page}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}
