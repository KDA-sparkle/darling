// Central registry of every tool bundled in the suite.
// The shell (sidebar, routing, dashboard) is generated from this list, so adding
// a module later is a matter of adding one entry here plus its page component.

export type ModuleId =
  | 'questfarm'
  | 'badges'
  | 'autobump'
  | 'twitch'
  | 'dbsearch'
  | 'greeter'
  | 'ttsbot'
  | 'checker'
  | 'onliner'
  | 'quickmsg'
  | 'embed'
  | 'workspaces'
  | 'themes'
  | 'archive'
  | 'serverstudio'
  | 'fakegames'
  | 'activity'
  | 'tracker'
  | 'tickets'
  | 'servermod'
  | 'link'
  | 'notifications'
  | 'jsonstudio'
  | 'modmanager'
  | 'stats'
  | 'servermgr'
  | 'webhookstudio'
  | 'scheduler'
  | 'friendmgr'
  | 'backup'
  | 'richpresence'
  | 'dynvalues'
  | 'lyrics'
  | 'voicemanager'
  | 'welcome'
  | 'afk'
  | 'giffavtransfer'
  | 'autofriend'
  | 'dmcloser'
  | 'fakepings'
  | 'cleaner'
  | 'autoreact'
  | 'botchecker'
  | 'automsg'
  | 'checkvc'
  | 'cryptotx'
  | 'dmlogger'
  | 'emojicopier'
  | 'ghostping'
  | 'gifforward'
  | 'guildtag'
  | 'usersearch'
  | 'getprofile'
  | 'invitelookup'
  | 'netstatus'
  | 'payments'
  | 'scamdetector'
  | 'statustracker'
  | 'profiletracker'
  | 'msglogger'
  | 'speedtest'
  | 'honeypot'
  | 'transferbans'
  | 'useractivity'
  | 'serveractivity'
  | 'serveranalytics'
  | 'reactlogger'
  | 'timedstatus'
  | 'typingsim'
  | 'randomnick'
  | 'autodelete'
  | 'pingread'
  | 'autoresponder'
  | 'dmpurge'
  | 'privacysweep'
  | 'ticketreply'
  | 'sessionguard'
  | 'valorant'
  | 'steamkey'
  | 'uwufarm'
  | 'guildclone'
  | 'dump'
  | 'idcollector'
  | 'giveaway'
  | 'cmdrunner'
  | 'cmdlib'
  | 'msgwiper'
  | 'selfbot'
  | 'bothub'

export type ModuleGroup =
  | 'presence'
  | 'automation'
  | 'server'
  | 'comms'
  | 'tools'
  | 'alerts'
  | 'customize'

export type ModuleStatus = 'planned' | 'wip' | 'ready'

export interface ModuleMeta {
  id: ModuleId
  /** i18n key for the display name. */
  nameKey: string
  /** i18n key for the one-line description. */
  descKey: string
  /** lucide-react icon name, resolved in the renderer. */
  icon: string
  group: ModuleGroup
  /** Uses the Discord user token → selfbot, against Discord ToS. */
  needsToken: boolean
  /** Origin project this module is ported from. */
  origin: string
  status: ModuleStatus
}

export const GROUP_ORDER: ModuleGroup[] = [
  'presence',
  'automation',
  'server',
  'comms',
  'tools',
  'alerts',
  'customize'
]

export const GROUP_LABEL: Record<ModuleGroup, string> = {
  presence: 'group.presence',
  automation: 'group.automation',
  server: 'group.server',
  comms: 'group.comms',
  tools: 'group.tools',
  alerts: 'group.alerts',
  customize: 'group.customize'
}

export const MODULES: ModuleMeta[] = [
  {
    id: 'tracker',
    nameKey: 'mod.tracker.name',
    descKey: 'mod.tracker.desc',
    icon: 'ListChecks',
    group: 'tools',
    needsToken: false,
    origin: 'discord quest dashboard',
    status: 'ready'
  },
  {
    id: 'activity',
    nameKey: 'mod.activity.name',
    descKey: 'mod.activity.desc',
    icon: 'Radio',
    group: 'presence',
    needsToken: false,
    origin: 'activity manager discord',
    status: 'ready'
  },
  {
    id: 'fakegames',
    nameKey: 'mod.fakegames.name',
    descKey: 'mod.fakegames.desc',
    icon: 'Gamepad2',
    group: 'presence',
    needsToken: false,
    origin: 'DiscordQuestSpoofer',
    status: 'ready'
  },
  {
    id: 'questfarm',
    nameKey: 'mod.questfarm.name',
    descKey: 'mod.questfarm.desc',
    icon: 'Swords',
    group: 'automation',
    needsToken: true,
    origin: 'discordquest farm token',
    status: 'ready'
  },
  {
    id: 'badges',
    nameKey: 'mod.badges.name',
    descKey: 'mod.badges.desc',
    icon: 'Award',
    group: 'automation',
    needsToken: true,
    origin: 'spoof-discord-badges',
    status: 'ready'
  },
  {
    id: 'autobump',
    nameKey: 'mod.autobump.name',
    descKey: 'mod.autobump.desc',
    icon: 'Megaphone',
    group: 'automation',
    needsToken: true,
    origin: 'nouveau/Autobumpr',
    status: 'ready'
  },
  {
    id: 'scheduler',
    nameKey: 'mod.scheduler.name',
    descKey: 'mod.scheduler.desc',
    icon: 'CalendarClock',
    group: 'automation',
    needsToken: true,
    origin: 'scheduler',
    status: 'ready'
  },
  {
    id: 'twitch',
    nameKey: 'mod.twitch.name',
    descKey: 'mod.twitch.desc',
    icon: 'Twitch',
    group: 'alerts',
    needsToken: false,
    origin: 'twitch notif',
    status: 'ready'
  },
  {
    id: 'dbsearch',
    nameKey: 'mod.dbsearch.name',
    descKey: 'mod.dbsearch.desc',
    icon: 'Database',
    group: 'tools',
    needsToken: false,
    origin: 'db search',
    status: 'ready'
  },
  {
    id: 'greeter',
    nameKey: 'mod.greeter.name',
    descKey: 'mod.greeter.desc',
    icon: 'DoorOpen',
    group: 'server',
    needsToken: false,
    origin: 'greeter welcome bot',
    status: 'ready'
  },
  {
    id: 'ttsbot',
    nameKey: 'mod.ttsbot.name',
    descKey: 'mod.ttsbot.desc',
    icon: 'Volume2',
    group: 'server',
    needsToken: false,
    origin: 'tts voice bot',
    status: 'ready'
  },
  {
    id: 'checker',
    nameKey: 'mod.checker.name',
    descKey: 'mod.checker.desc',
    icon: 'AtSign',
    group: 'tools',
    needsToken: false,
    origin: 'discord-checker',
    status: 'ready'
  },
  {
    id: 'onliner',
    nameKey: 'mod.onliner.name',
    descKey: 'mod.onliner.desc',
    icon: 'Users',
    group: 'presence',
    needsToken: true,
    origin: 'token onliner',
    status: 'ready'
  },
  {
    id: 'stats',
    nameKey: 'mod.stats.name',
    descKey: 'mod.stats.desc',
    icon: 'BarChart3',
    group: 'presence',
    needsToken: true,
    origin: 'stats',
    status: 'ready'
  },
  {
    id: 'quickmsg',
    nameKey: 'mod.quickmsg.name',
    descKey: 'mod.quickmsg.desc',
    icon: 'MessageSquareText',
    group: 'comms',
    needsToken: false,
    origin: 'quick messages',
    status: 'ready'
  },
  {
    id: 'embed',
    nameKey: 'mod.embed.name',
    descKey: 'mod.embed.desc',
    icon: 'LayoutTemplate',
    group: 'comms',
    needsToken: false,
    origin: 'embed studio',
    status: 'ready'
  },
  {
    id: 'webhookstudio',
    nameKey: 'mod.webhookstudio.name',
    descKey: 'mod.webhookstudio.desc',
    icon: 'Webhook',
    group: 'comms',
    needsToken: false,
    origin: 'webhook studio',
    status: 'ready'
  },
  {
    id: 'workspaces',
    nameKey: 'mod.workspaces.name',
    descKey: 'mod.workspaces.desc',
    icon: 'LayoutGrid',
    group: 'customize',
    needsToken: false,
    origin: 'multi-profile workspace',
    status: 'ready'
  },
  {
    id: 'themes',
    nameKey: 'mod.themes.name',
    descKey: 'mod.themes.desc',
    icon: 'Palette',
    group: 'customize',
    needsToken: false,
    origin: 'theme workshop',
    status: 'ready'
  },
  {
    id: 'archive',
    nameKey: 'mod.archive.name',
    descKey: 'mod.archive.desc',
    icon: 'Archive',
    group: 'tools',
    needsToken: false,
    origin: 'local message archive',
    status: 'ready'
  },
  {
    id: 'serverstudio',
    nameKey: 'mod.serverstudio.name',
    descKey: 'mod.serverstudio.desc',
    icon: 'Network',
    group: 'server',
    needsToken: false,
    origin: 'server structure pack',
    status: 'ready'
  },
  {
    id: 'servermgr',
    nameKey: 'mod.servermgr.name',
    descKey: 'mod.servermgr.desc',
    icon: 'Server',
    group: 'server',
    needsToken: true,
    origin: 'server manager',
    status: 'ready'
  },
  {
    id: 'friendmgr',
    nameKey: 'mod.friendmgr.name',
    descKey: 'mod.friendmgr.desc',
    icon: 'Contact',
    group: 'tools',
    needsToken: true,
    origin: 'friend manager',
    status: 'ready'
  },
  {
    id: 'backup',
    nameKey: 'mod.backup.name',
    descKey: 'mod.backup.desc',
    icon: 'DatabaseBackup',
    group: 'tools',
    needsToken: false,
    origin: 'backup center',
    status: 'ready'
  },
  {
    id: 'richpresence',
    nameKey: 'mod.richpresence.name',
    descKey: 'mod.richpresence.desc',
    icon: 'Twitch',
    group: 'presence',
    needsToken: true,
    origin: 'rich presence',
    status: 'ready'
  },
  {
    id: 'dynvalues',
    nameKey: 'mod.dynvalues.name',
    descKey: 'mod.dynvalues.desc',
    icon: 'Braces',
    group: 'presence',
    needsToken: false,
    origin: 'custom dynamic values',
    status: 'ready'
  },
  {
    id: 'lyrics',
    nameKey: 'mod.lyrics.name',
    descKey: 'mod.lyrics.desc',
    icon: 'Music',
    group: 'presence',
    needsToken: false,
    origin: 'lyrics manager',
    status: 'ready'
  },
  {
    id: 'voicemanager',
    nameKey: 'mod.voicemanager.name',
    descKey: 'mod.voicemanager.desc',
    icon: 'Mic',
    group: 'presence',
    needsToken: true,
    origin: 'voice manager',
    status: 'ready'
  },
  {
    id: 'welcome',
    nameKey: 'mod.welcome.name',
    descKey: 'mod.welcome.desc',
    icon: 'ShieldAlert',
    group: 'server',
    needsToken: true,
    origin: 'welcome & anti-raid',
    status: 'ready'
  },
  {
    id: 'afk',
    nameKey: 'mod.afk.name',
    descKey: 'mod.afk.desc',
    icon: 'MessageSquareText',
    group: 'automation',
    needsToken: true,
    origin: 'afk auto-reply',
    status: 'ready'
  },
  {
    id: 'giffavtransfer',
    nameKey: 'mod.giffavtransfer.name',
    descKey: 'mod.giffavtransfer.desc',
    icon: 'ImagePlay',
    group: 'tools',
    needsToken: true,
    origin: 'gif favorites transfer',
    status: 'ready'
  },
  {
    id: 'autofriend',
    nameKey: 'mod.autofriend.name',
    descKey: 'mod.autofriend.desc',
    icon: 'Contact',
    group: 'automation',
    needsToken: true,
    origin: 'auto friend',
    status: 'ready'
  },
  {
    id: 'dmcloser',
    nameKey: 'mod.dmcloser.name',
    descKey: 'mod.dmcloser.desc',
    icon: 'DoorOpen',
    group: 'comms',
    needsToken: true,
    origin: 'auto dm closer',
    status: 'ready'
  },
  {
    id: 'fakepings',
    nameKey: 'mod.fakepings.name',
    descKey: 'mod.fakepings.desc',
    icon: 'Bell',
    group: 'tools',
    needsToken: true,
    origin: 'fake pings',
    status: 'ready'
  },
  {
    id: 'cleaner',
    nameKey: 'mod.cleaner.name',
    descKey: 'mod.cleaner.desc',
    icon: 'Trash2',
    group: 'tools',
    needsToken: true,
    origin: 'account cleaner',
    status: 'ready'
  },
  {
    id: 'autoreact',
    nameKey: 'mod.autoreact.name',
    descKey: 'mod.autoreact.desc',
    icon: 'Smile',
    group: 'automation',
    needsToken: true,
    origin: 'auto react',
    status: 'ready'
  },
  {
    id: 'botchecker',
    nameKey: 'mod.botchecker.name',
    descKey: 'mod.botchecker.desc',
    icon: 'Bot',
    group: 'tools',
    needsToken: true,
    origin: 'bot checker',
    status: 'ready'
  },
  {
    id: 'automsg',
    nameKey: 'mod.automsg.name',
    descKey: 'mod.automsg.desc',
    icon: 'Send',
    group: 'comms',
    needsToken: true,
    origin: 'auto message sender',
    status: 'ready'
  },
  {
    id: 'checkvc',
    nameKey: 'mod.checkvc.name',
    descKey: 'mod.checkvc.desc',
    icon: 'PhoneCall',
    group: 'tools',
    needsToken: true,
    origin: 'check vc',
    status: 'ready'
  },
  {
    id: 'cryptotx',
    nameKey: 'mod.cryptotx.name',
    descKey: 'mod.cryptotx.desc',
    icon: 'Coins',
    group: 'tools',
    needsToken: false,
    origin: 'universal tx checker',
    status: 'ready'
  },
  {
    id: 'dmlogger',
    nameKey: 'mod.dmlogger.name',
    descKey: 'mod.dmlogger.desc',
    icon: 'Inbox',
    group: 'comms',
    needsToken: true,
    origin: 'DMLogger',
    status: 'ready'
  },
  {
    id: 'emojicopier',
    nameKey: 'mod.emojicopier.name',
    descKey: 'mod.emojicopier.desc',
    icon: 'Copy',
    group: 'server',
    needsToken: true,
    origin: 'emoji copier',
    status: 'ready'
  },
  {
    id: 'ghostping',
    nameKey: 'mod.ghostping.name',
    descKey: 'mod.ghostping.desc',
    icon: 'Ghost',
    group: 'alerts',
    needsToken: true,
    origin: 'GhostPingLogger',
    status: 'ready'
  },
  {
    id: 'gifforward',
    nameKey: 'mod.gifforward.name',
    descKey: 'mod.gifforward.desc',
    icon: 'Film',
    group: 'automation',
    needsToken: true,
    origin: 'GifForwarder',
    status: 'ready'
  },
  {
    id: 'guildtag',
    nameKey: 'mod.guildtag.name',
    descKey: 'mod.guildtag.desc',
    icon: 'Tag',
    group: 'presence',
    needsToken: true,
    origin: 'guildtagchanger',
    status: 'ready'
  },
  {
    id: 'usersearch',
    nameKey: 'mod.usersearch.name',
    descKey: 'mod.usersearch.desc',
    icon: 'UserSearch',
    group: 'tools',
    needsToken: true,
    origin: 'global user search',
    status: 'ready'
  },
  {
    id: 'getprofile',
    nameKey: 'mod.getprofile.name',
    descKey: 'mod.getprofile.desc',
    icon: 'ImageDown',
    group: 'tools',
    needsToken: true,
    origin: 'Get Profile',
    status: 'ready'
  },
  {
    id: 'invitelookup',
    nameKey: 'mod.invitelookup.name',
    descKey: 'mod.invitelookup.desc',
    icon: 'Link2',
    group: 'tools',
    needsToken: false,
    origin: 'Advanced Invite Lookup',
    status: 'ready'
  },
  {
    id: 'netstatus',
    nameKey: 'mod.netstatus.name',
    descKey: 'mod.netstatus.desc',
    icon: 'Activity',
    group: 'tools',
    needsToken: false,
    origin: 'Internet Status Checker',
    status: 'ready'
  },
  {
    id: 'payments',
    nameKey: 'mod.payments.name',
    descKey: 'mod.payments.desc',
    icon: 'Wallet',
    group: 'tools',
    needsToken: false,
    origin: 'Payment Settings V2',
    status: 'ready'
  },
  {
    id: 'scamdetector',
    nameKey: 'mod.scamdetector.name',
    descKey: 'mod.scamdetector.desc',
    icon: 'ShieldAlert',
    group: 'alerts',
    needsToken: true,
    origin: 'MrBeast Scam Detector',
    status: 'ready'
  },
  {
    id: 'statustracker',
    nameKey: 'mod.statustracker.name',
    descKey: 'mod.statustracker.desc',
    icon: 'Radar',
    group: 'alerts',
    needsToken: true,
    origin: 'Status Tracker',
    status: 'ready'
  },
  {
    id: 'profiletracker',
    nameKey: 'mod.profiletracker.name',
    descKey: 'mod.profiletracker.desc',
    icon: 'Camera',
    group: 'alerts',
    needsToken: true,
    origin: 'Profile Tracker',
    status: 'ready'
  },
  {
    id: 'msglogger',
    nameKey: 'mod.msglogger.name',
    descKey: 'mod.msglogger.desc',
    icon: 'ScrollText',
    group: 'comms',
    needsToken: true,
    origin: 'Message Logger',
    status: 'ready'
  },
  {
    id: 'speedtest',
    nameKey: 'mod.speedtest.name',
    descKey: 'mod.speedtest.desc',
    icon: 'Gauge',
    group: 'tools',
    needsToken: false,
    origin: 'Speedtest',
    status: 'ready'
  },
  {
    id: 'honeypot',
    nameKey: 'mod.honeypot.name',
    descKey: 'mod.honeypot.desc',
    icon: 'Siren',
    group: 'alerts',
    needsToken: true,
    origin: 'Honeypot',
    status: 'ready'
  },
  {
    id: 'transferbans',
    nameKey: 'mod.transferbans.name',
    descKey: 'mod.transferbans.desc',
    icon: 'Gavel',
    group: 'server',
    needsToken: true,
    origin: 'Transfer Bans',
    status: 'ready'
  },
  {
    id: 'useractivity',
    nameKey: 'mod.useractivity.name',
    descKey: 'mod.useractivity.desc',
    icon: 'Footprints',
    group: 'alerts',
    needsToken: true,
    origin: 'User Activity Tracker',
    status: 'ready'
  },
  {
    id: 'serveractivity',
    nameKey: 'mod.serveractivity.name',
    descKey: 'mod.serveractivity.desc',
    icon: 'Rss',
    group: 'alerts',
    needsToken: true,
    origin: 'Server Activity Viewer',
    status: 'ready'
  },
  {
    id: 'serveranalytics',
    nameKey: 'mod.serveranalytics.name',
    descKey: 'mod.serveranalytics.desc',
    icon: 'BarChart3',
    group: 'server',
    needsToken: true,
    origin: 'Server Analytics',
    status: 'ready'
  },
  {
    id: 'reactlogger',
    nameKey: 'mod.reactlogger.name',
    descKey: 'mod.reactlogger.desc',
    icon: 'SmilePlus',
    group: 'alerts',
    needsToken: true,
    origin: 'Reaction Logger',
    status: 'ready'
  },
  {
    id: 'timedstatus',
    nameKey: 'mod.timedstatus.name',
    descKey: 'mod.timedstatus.desc',
    icon: 'Clock',
    group: 'presence',
    needsToken: true,
    origin: 'Timed Status',
    status: 'ready'
  },
  {
    id: 'typingsim',
    nameKey: 'mod.typingsim.name',
    descKey: 'mod.typingsim.desc',
    icon: 'Keyboard',
    group: 'tools',
    needsToken: true,
    origin: 'Typing Simulator',
    status: 'ready'
  },
  {
    id: 'randomnick',
    nameKey: 'mod.randomnick.name',
    descKey: 'mod.randomnick.desc',
    icon: 'Tag',
    group: 'automation',
    needsToken: true,
    origin: 'Random Nickname',
    status: 'ready'
  },
  {
    id: 'autodelete',
    nameKey: 'mod.autodelete.name',
    descKey: 'mod.autodelete.desc',
    icon: 'Trash2',
    group: 'automation',
    needsToken: true,
    origin: 'Auto Delete',
    status: 'ready'
  },
  {
    id: 'pingread',
    nameKey: 'mod.pingread.name',
    descKey: 'mod.pingread.desc',
    icon: 'Radar',
    group: 'automation',
    needsToken: true,
    origin: 'Ping Auto Read',
    status: 'ready'
  },
  {
    id: 'autoresponder',
    nameKey: 'mod.autoresponder.name',
    descKey: 'mod.autoresponder.desc',
    icon: 'MessageSquare',
    group: 'automation',
    needsToken: true,
    origin: 'Auto Responder',
    status: 'ready'
  },
  {
    id: 'dmpurge',
    nameKey: 'mod.dmpurge.name',
    descKey: 'mod.dmpurge.desc',
    icon: 'Eraser',
    group: 'tools',
    needsToken: true,
    origin: 'DM Purge',
    status: 'ready'
  },
  {
    id: 'privacysweep',
    nameKey: 'mod.privacysweep.name',
    descKey: 'mod.privacysweep.desc',
    icon: 'ShieldAlert',
    group: 'tools',
    needsToken: true,
    origin: 'Privacy Sweep',
    status: 'ready'
  },
  {
    id: 'ticketreply',
    nameKey: 'mod.ticketreply.name',
    descKey: 'mod.ticketreply.desc',
    icon: 'Ticket',
    group: 'automation',
    needsToken: true,
    origin: 'Ticket Replier',
    status: 'ready'
  },
  {
    id: 'sessionguard',
    nameKey: 'mod.sessionguard.name',
    descKey: 'mod.sessionguard.desc',
    icon: 'ShieldCheck',
    group: 'tools',
    needsToken: true,
    origin: 'Session Guard',
    status: 'ready'
  },
  {
    id: 'valorant',
    nameKey: 'mod.valorant.name',
    descKey: 'mod.valorant.desc',
    icon: 'Crosshair',
    group: 'tools',
    needsToken: false,
    origin: 'Valorant Fetcher',
    status: 'ready'
  },
  {
    id: 'steamkey',
    nameKey: 'mod.steamkey.name',
    descKey: 'mod.steamkey.desc',
    icon: 'KeyRound',
    group: 'tools',
    needsToken: true,
    origin: 'Steam Key Redeemer',
    status: 'ready'
  },
  {
    id: 'uwufarm',
    nameKey: 'mod.uwufarm.name',
    descKey: 'mod.uwufarm.desc',
    icon: 'Sparkles',
    group: 'automation',
    needsToken: true,
    origin: 'UwU Farm',
    status: 'ready'
  },
  {
    id: 'guildclone',
    nameKey: 'mod.guildclone.name',
    descKey: 'mod.guildclone.desc',
    icon: 'Copy',
    group: 'server',
    needsToken: true,
    origin: 'Server Cloner',
    status: 'ready'
  },
  {
    id: 'dump',
    nameKey: 'mod.dump.name',
    descKey: 'mod.dump.desc',
    icon: 'Archive',
    group: 'tools',
    needsToken: true,
    origin: 'Reworked Dump',
    status: 'ready'
  },
  {
    id: 'idcollector',
    nameKey: 'mod.idcollector.name',
    descKey: 'mod.idcollector.desc',
    icon: 'ScanLine',
    group: 'tools',
    needsToken: true,
    origin: 'ID Scraper',
    status: 'ready'
  },
  {
    id: 'giveaway',
    nameKey: 'mod.giveaway.name',
    descKey: 'mod.giveaway.desc',
    icon: 'Gift',
    group: 'automation',
    needsToken: true,
    origin: 'Giveaway Joiner',
    status: 'ready'
  },
  {
    id: 'cmdrunner',
    nameKey: 'mod.cmdrunner.name',
    descKey: 'mod.cmdrunner.desc',
    icon: 'Terminal',
    group: 'automation',
    needsToken: true,
    origin: 'Custom Command Runner',
    status: 'ready'
  },
  {
    id: 'cmdlib',
    nameKey: 'mod.cmdlib.name',
    descKey: 'mod.cmdlib.desc',
    icon: 'BookMarked',
    group: 'tools',
    needsToken: true,
    origin: 'Enhanced Command Viewer',
    status: 'ready'
  },
  {
    id: 'msgwiper',
    nameKey: 'mod.msgwiper.name',
    descKey: 'mod.msgwiper.desc',
    icon: 'Flame',
    group: 'tools',
    needsToken: true,
    origin: 'Message Wiper',
    status: 'ready'
  },
  {
    id: 'selfbot',
    nameKey: 'mod.selfbot.name',
    descKey: 'mod.selfbot.desc',
    icon: 'PlugZap',
    group: 'tools',
    needsToken: true,
    origin: 'selfbot connection hub',
    status: 'ready'
  },
  {
    id: 'bothub',
    nameKey: 'mod.bothub.name',
    descKey: 'mod.bothub.desc',
    icon: 'Bot',
    group: 'tools',
    needsToken: false,
    origin: 'bot connection hub',
    status: 'ready'
  },
  {
    id: 'tickets',
    nameKey: 'mod.tickets.name',
    descKey: 'mod.tickets.desc',
    icon: 'Ticket',
    group: 'server',
    needsToken: false,
    origin: 'ticket manager bot',
    status: 'ready'
  },
  {
    id: 'servermod',
    nameKey: 'mod.servermod.name',
    descKey: 'mod.servermod.desc',
    icon: 'ShieldCheck',
    group: 'server',
    needsToken: false,
    origin: 'crow bots gestion',
    status: 'ready'
  },
  {
    id: 'link',
    nameKey: 'mod.link.name',
    descKey: 'mod.link.desc',
    icon: 'Smartphone',
    group: 'tools',
    needsToken: false,
    origin: 'phone companion',
    status: 'ready'
  },
  {
    id: 'notifications',
    nameKey: 'mod.notifications.name',
    descKey: 'mod.notifications.desc',
    icon: 'Bell',
    group: 'alerts',
    needsToken: false,
    origin: 'cross-module notification hub',
    status: 'ready'
  },
  {
    id: 'jsonstudio',
    nameKey: 'mod.jsonstudio.name',
    descKey: 'mod.jsonstudio.desc',
    icon: 'Braces',
    group: 'tools',
    needsToken: false,
    origin: 'json studio',
    status: 'ready'
  },
  {
    id: 'modmanager',
    nameKey: 'mod.modmanager.name',
    descKey: 'mod.modmanager.desc',
    icon: 'SlidersHorizontal',
    group: 'tools',
    needsToken: false,
    origin: 'module manager',
    status: 'ready'
  }
]

export const MODULE_BY_ID: Record<ModuleId, ModuleMeta> = Object.fromEntries(
  MODULES.map((m) => [m.id, m])
) as Record<ModuleId, ModuleMeta>

// The Module Manager can never hide itself (otherwise it becomes unreachable).
export const ALWAYS_VISIBLE: ModuleId[] = ['modmanager']

/** Sort a module list by a user-defined id order; unlisted ids keep their
 *  original relative order, after the listed ones. */
export function sortByOrder(mods: ModuleMeta[], order: string[]): ModuleMeta[] {
  if (!order.length) return mods
  const rank = (id: string): number => {
    const i = order.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  return [...mods].sort((a, b) => rank(a.id) - rank(b.id))
}

/** Modules visible in the shell, honouring hidden ids + custom order. */
export function visibleModules(hidden: string[], order: string[]): ModuleMeta[] {
  const shown = MODULES.filter((m) => ALWAYS_VISIBLE.includes(m.id) || !hidden.includes(m.id))
  return sortByOrder(shown, order)
}
