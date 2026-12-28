// Every file Darling writes in userData that a backup carries. Nothing else is
// ever exported or restored: the folder also holds Chromium's live files (locks,
// databases, its key), which cannot be replaced while the app runs.
// `npm run check:backup` fails when the code writes a file this list misses.

// One config.json per module, kept per Discord account.
const PER_ACCOUNT = [
  'afk', 'autobump', 'autodelete', 'autofriend', 'automsg', 'autoreact', 'autoresponder', 'botchecker', 'checkvc',
  'cleaner', 'cmdlib', 'cmdrunner', 'dmcloser', 'dmlogger', 'dmpurge', 'dump', 'emojicopier', 'fakepings',
  'getprofile', 'ghostping', 'gifforward', 'giveaway', 'guildclone', 'guildtag', 'honeypot', 'idcollector',
  'msglogger', 'msgwiper', 'pingread', 'privacysweep', 'profiletracker', 'randomnick', 'reactlogger',
  'richpresence', 'scamdetector', 'serveractivity', 'serveranalytics', 'sessionguard', 'statustracker', 'steamkey',
  'ticketreply', 'timedstatus', 'transferbans', 'typingsim', 'useractivity', 'usersearch', 'uwufarm',
  'voicemanager', 'welcome'
]

// folder -> the files in it. A .json entry also covers its .bak.
const OTHER: Record<string, (string | RegExp)[]> = {
  activity: ['config.json', 'catalog.json', 'profiles.json', 'presets.json', /^assets\/[0-9a-f]{64}\.[a-z0-9]+$/],
  autobump: ['tasks.json', 'account.json'],
  autoresponder: ['stats.json'],
  badges: ['state.json', 'games.json'],
  bots: ['vault.json', 'removed.json'],
  checker: [/^disponibles_\d+\.txt$/],
  cmdlib: ['library.json'],
  cryptotx: ['config.json'],
  data: ['settings.json', 'vault.json', 'window.json'],
  dynvalues: ['values.json'],
  embed: ['templates.json'],
  fakegames: ['catalog.json', 'favorites.json'],
  getprofile: [/^cards\/\w+\.png$/],
  giffavtransfer: ['config.json', /^backups\/[\w-]+\.txt$/],
  greeter: ['store.json'],
  idcollector: ['ids.json'],
  link: ['store.json'],
  lyrics: ['config.json'],
  notifications: ['settings.json'],
  onliner: ['store.json'],
  payments: ['config.json'],
  profiles: ['store.json'],
  profiletracker: [/^avatars\/[\w-]+\.(png|jpe?g|gif|webp)$/],
  questfarm: ['journal.json'],
  quickmsg: ['store.json', /^quick-messages-\d+\.json$/],
  scheduler: ['jobs.json'],
  selfbot: ['config.json'],
  servermod: ['store.json'],
  serverstudio: ['tokens.json'],
  stats: ['counts.json'],
  themes: ['store.json'],
  tickets: ['store.json'],
  tracker: ['state.json', 'lab-state.json'],
  ttsbot: ['store.json'],
  twitch: ['store.json'],
  voicemanager: ['telemetry.json'],
  webhooks: ['store.json']
}

export const FOLDERS = [...new Set([...PER_ACCOUNT, ...Object.keys(OTHER)])]

/** Whether this path, relative to userData with "/", is one of Darling's files. */
export function isBackupFile(rel: string): boolean {
  const parts = rel.toLowerCase().split('/')
  // Windows would read these as another name: "LOCALS~1", "a.", "a ", "a:stream"
  if (parts.some((p) => /~\d|:|[. ]$/.test(p))) return false
  const folder = parts[0]
  const name = parts.slice(1).join('/')
  const rules = [...(PER_ACCOUNT.includes(folder) ? ['config.json'] : []), ...(Object.hasOwn(OTHER, folder) ? OTHER[folder] : [])]
  return rules.some((r) =>
    typeof r === 'string' ? name === r || (r.endsWith('.json') && name === `${r}.bak`) : r.test(name)
  )
}
