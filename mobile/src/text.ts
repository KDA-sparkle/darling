// The phone app's own strings. Module names come from the desktop dictionary.
import names from 'virtual:module-names'

export type Lang = 'fr' | 'en'
export const lang: Lang = navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en'

const fr = {
  appTagline: 'Pilote Darling depuis ton téléphone.',
  pairTitle: 'Relier ton PC',
  pairStep1: 'Sur le PC, ouvre Darling, module Liaison téléphone, et lance l’appairage.',
  pairStep2: 'Scanne le QR affiché, ou colle le code copié.',
  scan: 'Scanner le QR',
  paste: 'Coller le code',
  pasteHint: 'Colle ici le code d’appairage copié depuis le PC.',
  pair: 'Relier',
  cancel: 'Annuler',
  badCode: 'Ce code n’est pas un code d’appairage Darling. Copie-le en entier depuis le PC.',
  badVersion: 'Ce code vient d’une autre version de Darling. Mets à jour l’app.',
  scanFailed: 'Le scan n’a pas abouti. Tu peux coller le code à la place.',
  privacy: 'Le téléphone ne reçoit jamais tes tokens. Tout ce qui passe par Discord est chiffré avec une clé que seuls ton PC et ce téléphone connaissent.',
  online: 'PC en ligne',
  offline: 'PC hors ligne',
  connecting: 'Connexion…',
  netError: 'Pas de connexion Internet sur le téléphone.',
  offlineHint: 'Le PC est éteint, en veille, ou Darling est fermé. Les commandes reviendront quand il sera de retour.',
  lastSeen: 'Vu {time}',
  justNow: 'à l’instant',
  minutesAgo: 'il y a {n} min',
  hoursAgo: 'il y a {n} h',
  at: 'le {date}',
  modules: 'Modules',
  bots: 'Bots',
  selfbot: 'Comptes selfbot',
  noModules: 'Aucun module bot sur ce PC.',
  noBots: 'Aucun bot dans le coffre du PC.',
  noSelfbot: 'Aucun module selfbot sur ce PC.',
  tabHome: 'Accueil',
  tabSelfbot: 'Selfbot',
  tabBots: 'Bots',
  overview: 'Vue d’ensemble',
  statBots: 'Bots',
  statModules: 'Modules',
  statSelfbot: 'Selfbot',
  active: 'actifs',
  runningNow: 'En marche',
  nothingRunning: 'Rien d’actif pour l’instant. Active un module ou un bot pour le voir ici.',
  kindBot: 'Bot',
  kindModule: 'Module',
  kindSelfbot: 'Selfbot',
  manageHint: 'Gère tes hubs et tes modules depuis les onglets en bas.',
  serversManaged: '{n} serveurs gérés',
  moreRunning: '+{n} de plus',
  hubIdle: 'au repos',
  activityTitle: 'Dernières activités',
  noActivity: 'Rien de récent. Les changements apparaîtront ici.',
  actOn: 'activé',
  actOff: 'désactivé',
  actLive: 'connecté',
  actError: 'en erreur',
  actOffline: 'déconnecté',
  gestion: 'Gestion',
  manageServers: 'Serveurs gérés',
  noServersOnline: 'Allume le bot pour voir et régler ses serveurs.',
  noServers: 'Ce bot ne gère aucun serveur.',
  svmSwitches: 'Protections',
  svmSettings: 'Réglages fins',
  prefixLabel: 'Préfixe des commandes',
  antilinkScope: 'Portée de l’anti-lien',
  antilinkInvite: 'Invitations Discord',
  antilinkAll: 'Tous les liens',
  badPrefix: 'Préfixe invalide (1 à 8 caractères).',
  svmPickers: 'Salons, rôles & messages',
  svmChannelsHead: 'Salons',
  svmRolesHead: 'Rôles',
  svmBadwordsHead: 'Mots interdits',
  svmTextsHead: 'Arrivées / départs',
  pickLoading: 'Chargement des salons et rôles…',
  pickNone: 'Aucun',
  pickEmpty: 'Aucun pour l’instant',
  pickAdd: 'Ajouter…',
  pickAddBtn: 'Ajouter',
  svmBadwordAdd: 'nouveau mot',
  twPresenceTitle: 'Présence des bots',
  twKeepOnline: 'Garder les bots en ligne',
  twKeepHint: 'La présence (statut + activité) ne s’affiche sur Discord que si c’est activé.',
  twStatus: 'Statut',
  twActivity: 'Activité',
  twActivityText: 'Texte de l’activité',
  twSaveName: 'Renommer',
  twOnline: 'en ligne',
  twOffline: 'hors ligne',
  sbSettingsLabel: 'Réglages',
  sbListAdd: 'nouvel élément',
  sbListAddBtn: 'Ajouter',
  accountFallback: 'Compte',
  allAccounts: 'Tous les comptes',
  servers: '{n} serveur(s)',
  linkLive: 'actif',
  linkConnecting: 'connexion',
  linkError: 'erreur',
  linkOffline: 'arrêté',
  refused: 'Le PC a refusé : {detail}',
  timeout: 'Pas de réponse du PC. Rien n’a été confirmé.',
  network: 'Commande non envoyée. Vérifie la connexion.',
  refresh: 'Actualiser',
  settings: 'Réglages',
  forget: 'Oublier ce PC',
  forgetConfirm: 'Oublier ce PC sur ce téléphone ? Pour couper l’accès pour de bon, dissocie aussi le téléphone depuis Darling sur le PC.',
  revokedTitle: 'Liaison coupée',
  revokedBody: 'Ce téléphone a été dissocié depuis le PC. Lance un nouvel appairage pour le relier à nouveau.',
  repair: 'Relier à nouveau',
  version: 'Version {v}',
  updateTitle: 'Mise à jour {v} disponible',
  updateBody: 'Téléchargement automatique, Android te demandera de confirmer l’installation.',
  updatePermission: 'Autorise Darling Remote à installer des applis, puis appuie à nouveau sur Installer.',
  updateError: 'Le téléchargement a échoué. Réessaie plus tard.',
  updateAction: 'Installer'
}
type Key = keyof typeof fr
const en: Record<Key, string> = {
  appTagline: 'Control Darling from your phone.',
  pairTitle: 'Link your PC',
  pairStep1: 'On the PC, open Darling, Phone Link module, and start pairing.',
  pairStep2: 'Scan the QR code shown, or paste the copied code.',
  scan: 'Scan the QR code',
  paste: 'Paste the code',
  pasteHint: 'Paste the pairing code copied from the PC here.',
  pair: 'Link',
  cancel: 'Cancel',
  badCode: 'This is not a Darling pairing code. Copy it whole from the PC.',
  badVersion: 'This code comes from another version of Darling. Update the app.',
  scanFailed: 'The scan did not work. You can paste the code instead.',
  privacy: 'The phone never receives your tokens. Everything that goes through Discord is encrypted with a key only your PC and this phone know.',
  online: 'PC online',
  offline: 'PC offline',
  connecting: 'Connecting…',
  netError: 'The phone has no Internet connection.',
  offlineHint: 'The PC is off, asleep, or Darling is closed. Controls come back when it does.',
  lastSeen: 'Seen {time}',
  justNow: 'just now',
  minutesAgo: '{n} min ago',
  hoursAgo: '{n} h ago',
  at: 'on {date}',
  modules: 'Modules',
  bots: 'Bots',
  selfbot: 'Selfbot accounts',
  noModules: 'No bot modules on this PC.',
  noBots: 'No bots in the PC vault.',
  noSelfbot: 'No selfbot modules on this PC.',
  tabHome: 'Home',
  tabSelfbot: 'Selfbot',
  tabBots: 'Bots',
  overview: 'Overview',
  statBots: 'Bots',
  statModules: 'Modules',
  statSelfbot: 'Selfbot',
  active: 'active',
  runningNow: 'Running',
  nothingRunning: 'Nothing active yet. Turn a module or a bot on to see it here.',
  kindBot: 'Bot',
  kindModule: 'Module',
  kindSelfbot: 'Selfbot',
  manageHint: 'Manage your hubs and modules from the tabs below.',
  serversManaged: '{n} servers managed',
  moreRunning: '+{n} more',
  hubIdle: 'idle',
  activityTitle: 'Recent activity',
  noActivity: 'Nothing recent. Changes will show up here.',
  actOn: 'turned on',
  actOff: 'turned off',
  actLive: 'connected',
  actError: 'error',
  actOffline: 'disconnected',
  gestion: 'Management',
  manageServers: 'Managed servers',
  noServersOnline: 'Turn the bot on to see and tune its servers.',
  noServers: 'This bot manages no server.',
  svmSwitches: 'Protections',
  svmSettings: 'Fine settings',
  prefixLabel: 'Command prefix',
  antilinkScope: 'Anti-link scope',
  antilinkInvite: 'Discord invites',
  antilinkAll: 'All links',
  badPrefix: 'Invalid prefix (1 to 8 characters).',
  svmPickers: 'Channels, roles & messages',
  svmChannelsHead: 'Channels',
  svmRolesHead: 'Roles',
  svmBadwordsHead: 'Bad words',
  svmTextsHead: 'Join / leave',
  pickLoading: 'Loading channels and roles…',
  pickNone: 'None',
  pickEmpty: 'None yet',
  pickAdd: 'Add…',
  pickAddBtn: 'Add',
  svmBadwordAdd: 'new word',
  twPresenceTitle: 'Bot presence',
  twKeepOnline: 'Keep bots online',
  twKeepHint: 'Presence (status + activity) only shows on Discord while this is on.',
  twStatus: 'Status',
  twActivity: 'Activity',
  twActivityText: 'Activity text',
  twSaveName: 'Rename',
  twOnline: 'online',
  twOffline: 'offline',
  sbSettingsLabel: 'Settings',
  sbListAdd: 'new item',
  sbListAddBtn: 'Add',
  accountFallback: 'Account',
  allAccounts: 'All accounts',
  servers: '{n} server(s)',
  linkLive: 'running',
  linkConnecting: 'connecting',
  linkError: 'error',
  linkOffline: 'stopped',
  refused: 'The PC refused: {detail}',
  timeout: 'No answer from the PC. Nothing was confirmed.',
  network: 'Command not sent. Check the connection.',
  refresh: 'Refresh',
  settings: 'Settings',
  forget: 'Forget this PC',
  forgetConfirm: 'Forget this PC on this phone? To cut access for good, also unpair the phone from Darling on the PC.',
  revokedTitle: 'Link cut',
  revokedBody: 'This phone was unpaired from the PC. Start a new pairing to link it again.',
  repair: 'Link again',
  version: 'Version {v}',
  updateTitle: 'Update {v} available',
  updateBody: 'Downloaded for you, Android will ask you to confirm the install.',
  updatePermission: 'Allow Darling Remote to install apps, then tap Install again.',
  updateError: 'The download failed. Try again later.',
  updateAction: 'Install'
}

export function t(key: Key, vars?: Record<string, string | number>): string {
  let s = (lang === 'fr' ? fr : en)[key]
  for (const [k, v] of Object.entries(vars ?? {})) s = s.split(`{${k}}`).join(String(v))
  return s
}

/** A module name as the desktop shows it. */
export const moduleName = (nameKey: string): string => names[lang][nameKey] ?? names.fr[nameKey] ?? nameKey

/** Labels for the Server Manager switches the phone can flip, per key. */
const svmLabels: Record<string, { fr: string; en: string }> = {
  enabled: { fr: 'Gestion active', en: 'Management on' },
  antispam: { fr: 'Anti-spam', en: 'Anti-spam' },
  antilink: { fr: 'Anti-lien', en: 'Anti-link' },
  antimassmention: { fr: 'Anti-mentions de masse', en: 'Anti-mass-mention' },
  antibadword: { fr: 'Mots interdits', en: 'Bad words' },
  antitoken: { fr: 'Anti-raid', en: 'Anti-raid' },
  antitokenLock: { fr: 'Verrouillage anti-raid', en: 'Anti-raid lock' },
  autopublish: { fr: 'Publication auto', en: 'Auto-publish' },
  publicCommands: { fr: 'Commandes publiques', en: 'Public commands' }
}
export const svmToggleLabel = (key: string): string => {
  const e = svmLabels[key]
  return e ? e[lang] : key
}

/** Labels for the Server Manager sensitivities the phone can tune, per key. */
const svmNumberLabels: Record<string, { fr: string; en: string }> = {
  antispamCount: { fr: 'Messages avant anti-spam', en: 'Messages before anti-spam' },
  antispamWindow: { fr: 'Fenêtre anti-spam (s)', en: 'Anti-spam window (s)' },
  antimassmentionCount: { fr: 'Mentions max par message', en: 'Max mentions per message' },
  antitokenCount: { fr: 'Arrivées avant anti-raid', en: 'Joins before anti-raid' },
  antitokenWindow: { fr: 'Fenêtre anti-raid (s)', en: 'Anti-raid window (s)' },
  clearLimit: { fr: 'Limite du /clear', en: 'Clear limit' }
}
export const svmNumberLabel = (key: string): string => {
  const e = svmNumberLabels[key]
  return e ? e[lang] : key
}

/** Labels for the Server Manager channel/role/text fields the phone can set. */
const svmFieldLabels: Record<string, { fr: string; en: string }> = {
  logChannelId: { fr: 'Salon des sanctions', en: 'Sanctions channel' },
  modLogChannelId: { fr: 'Logs de modération', en: 'Moderation logs' },
  messageLogChannelId: { fr: 'Logs des messages', en: 'Message logs' },
  voiceLogChannelId: { fr: 'Logs vocaux', en: 'Voice logs' },
  roleLogChannelId: { fr: 'Logs des rôles', en: 'Role logs' },
  boostLogChannelId: { fr: 'Logs de boost', en: 'Boost logs' },
  raidLogChannelId: { fr: 'Logs anti-raid', en: 'Anti-raid logs' },
  suggestionChannelId: { fr: 'Salon des suggestions', en: 'Suggestions channel' },
  joinChannelId: { fr: 'Salon d’arrivée', en: 'Welcome channel' },
  leaveChannelId: { fr: 'Salon de départ', en: 'Goodbye channel' },
  tempvocHubId: { fr: 'Vocal « créer le mien »', en: 'Join-to-create voice' },
  muteRoleId: { fr: 'Rôle muet', en: 'Mute role' },
  modRoleIds: { fr: 'Rôles modérateurs', en: 'Moderator roles' },
  noderankRoleIds: { fr: 'Rôles protégés (no-derank)', en: 'Protected roles (no-derank)' },
  raidPingRoleIds: { fr: 'Rôles pingés en raid', en: 'Roles pinged on raid' },
  picOnlyChannelIds: { fr: 'Salons photo uniquement', en: 'Picture-only channels' },
  noLogChannelIds: { fr: 'Salons exclus des logs', en: 'Channels excluded from logs' },
  joinMessage: { fr: 'Message d’arrivée', en: 'Welcome message' },
  leaveMessage: { fr: 'Message de départ', en: 'Goodbye message' }
}
export const svmFieldLabel = (key: string): string => {
  const e = svmFieldLabels[key]
  return e ? e[lang] : key
}

/** Bot presence status + activity labels (Twitch Notif bots). */
const twStatusLabels: Record<string, { fr: string; en: string }> = {
  online: { fr: 'En ligne', en: 'Online' },
  idle: { fr: 'Absent', en: 'Idle' },
  dnd: { fr: 'Ne pas déranger', en: 'Do not disturb' },
  invisible: { fr: 'Invisible', en: 'Invisible' }
}
const twActivityLabels: Record<string, { fr: string; en: string }> = {
  PLAYING: { fr: 'Joue à', en: 'Playing' },
  STREAMING: { fr: 'Diffuse', en: 'Streaming' },
  LISTENING: { fr: 'Écoute', en: 'Listening' },
  WATCHING: { fr: 'Regarde', en: 'Watching' },
  COMPETING: { fr: 'Compétition', en: 'Competing' }
}
export const twStatusLabel = (key: string): string => twStatusLabels[key]?.[lang] ?? key
export const twActivityLabel = (key: string): string => twActivityLabels[key]?.[lang] ?? key

export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000)
  if (s < 60) return t('justNow')
  if (s < 3600) return t('minutesAgo', { n: Math.floor(s / 60) })
  if (s < 86400) return t('hoursAgo', { n: Math.floor(s / 3600) })
  return t('at', { date: new Date(at).toLocaleDateString(lang) })
}
