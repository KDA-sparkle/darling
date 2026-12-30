// User-facing changelog, shown by the "What's new" modal when the app version
// changes (and from Settings → Diagnostics). Newest first. Keep entries short
// and user-facing, not every commit, just what people will notice.

export interface ChangeItem {
  kind: 'feat' | 'fix'
  fr: string
  en: string
}

export interface ChangeEntry {
  version: string
  date: string // YYYY-MM-DD
  items: ChangeItem[]
}

// Sneak peek at what's being worked on or lined up next, shown by the "Coming
// soon" teaser (auto-popped when this list changes) and from Settings. Keep it
// honest: 'wip' = actively in progress, 'planned' = lined up but not started.
export type UpcomingStatus = 'wip' | 'planned'

export interface UpcomingItem {
  status: UpcomingStatus
  fr: string
  en: string
}

export const UPCOMING: UpcomingItem[] = [
  {
    status: 'wip',
    fr: 'Nouveaux modules en cours de portage.',
    en: 'New modules being ported.'
  }
]

/**
 * A stable fingerprint of the roadmap, so the teaser can tell when the list
 * changed (new item, reworded, status flipped) and re-surface itself once.
 */
export function roadmapSignature(): string {
  return UPCOMING.map((u) => `${u.status}:${u.en}`).join('|')
}

export const CHANGELOG: ChangeEntry[] = [
  {
    version: '1.122.2',
    date: '2026-12-30',
    items: [
      { kind: 'fix', fr: 'Bot TTS : la voix ne marmonne plus quand il n’y a rien de lisible ; les pseudos décorés sont dits normalement ou remplacés par « Quelqu’un ».', en: 'TTS bot: the voice no longer mumbles when there is nothing to read; decorated names are said normally or replaced by “Quelqu’un” (someone).' }
    ]
  },
  {
    version: '1.122.1',
    date: '2026-12-30',
    items: [
      { kind: 'fix', fr: 'Bot TTS : le pseudo n’est plus répété quand la même personne envoie plusieurs messages de suite.', en: 'TTS bot: the name is no longer repeated when the same person sends several messages in a row.' }
    ]
  },
  {
    version: '1.122.0',
    date: '2026-12-30',
    items: [
      { kind: 'feat', fr: 'Nouvelle voix gratuite Estelle HD : plus naturelle qu’Estelle, mais plus lente (2 à 4 secondes par message). Téléchargement séparé de 703 Mo, environ 2 Go de mémoire pendant la lecture. Crédit : Pocket TTS, © Kyutai, CC BY 4.0.', en: 'New free voice, Estelle HD: more natural than Estelle, but slower (2 to 4 seconds per message). Separate 703 MB download, about 2 GB of memory while reading. Credit: Pocket TTS, © Kyutai, CC BY 4.0.' },
      { kind: 'feat', fr: 'Bot TTS : il peut dire qui rejoint ou quitte le salon vocal (« Alice a rejoint le salon. »). À allumer serveur par serveur avec « Annoncer les arrivées et les départs », éteint par défaut. Les mouvements rapprochés sont regroupés, les autres bots ignorés.', en: 'TTS Bot: it can say who joins or leaves the voice channel (“Alice a rejoint le salon.”). Turn it on server by server with “Announce arrivals and departures”, off by default. Moves close together are grouped, other bots are ignored.' },
      { kind: 'fix', fr: 'Get Profile, Global User Search et Guild Tag : un blocage Cloudflare n’est plus présenté comme un compte restreint, et un refus 401 conseille de reconnecter le compte si ça continue. Guild Tag explique plus d’erreurs en français.', en: 'Get Profile, Global User Search and Guild Tag: a Cloudflare block is no longer shown as a restricted account, and a 401 refusal suggests reconnecting the account if it keeps happening. Guild Tag explains more errors in French.' }
    ]
  },
  {
    version: '1.121.4',
    date: '2026-12-30',
    items: [
      { kind: 'fix', fr: 'Ghost Ping et Honeypot disent « Webhook refusé » quand le webhook est mauvais ou supprimé, au lieu d’un simple « HTTP 401 » qui laissait croire à un souci de token.', en: 'Ghost Ping and Honeypot say "Webhook refused" when the webhook is wrong or deleted, instead of a bare "HTTP 401" that looked like a token problem.' }
    ]
  },
  {
    version: '1.121.3',
    date: '2026-12-30',
    items: [
      { kind: 'fix', fr: 'Get Profile, Global User Search et Guild Tag disent la vraie cause d’un refus (compte restreint, limite Discord, réseau) au lieu de « Non autorisé (token ?) » ou « HTTP 401 ». Le token, déjà validé à la connexion, n’est pas accusé à tort.', en: 'Get Profile, Global User Search and Guild Tag name the real cause of a refusal (restricted account, Discord limit, network) instead of "Unauthorized (token?)" or "HTTP 401". The token, already checked at connect, is no longer blamed by mistake.' }
    ]
  },
  {
    version: '1.121.2',
    date: '2026-12-29',
    items: [
      { kind: 'fix', fr: 'Internet coupé au démarrage d’un module : la plupart des modules réessaient tout seuls, quelques fois, au lieu d’abandonner. La cause reste affichée.', en: 'No Internet when a module starts: most modules now retry on their own, a few times, instead of giving up. The cause stays on screen.' },
      { kind: 'fix', fr: 'Un souci passager pendant le renouvellement d’un token ne marque plus le compte comme révoqué.', en: 'A passing problem while renewing a token no longer marks the account as revoked.' },
      { kind: 'fix', fr: 'Un token collé d’un autre compte, ou refusé par Discord, n’écrase plus l’ancien.', en: 'A pasted token from another account, or one Discord rejects, no longer overwrites the old one.' },
      { kind: 'fix', fr: 'Supprimer un compte arrête aussi sa connexion.', en: 'Removing an account also closes its connection.' },
      { kind: 'fix', fr: 'Quest Farm dit la vraie cause au lieu d’accuser le token.', en: 'Quest Farm names the real cause instead of blaming the token.' },
      { kind: 'fix', fr: 'Journaux : plus de morceau de token ni de données du profil dans Quest Farm et Onliner.', en: 'Logs: no more token pieces or profile data in Quest Farm and Onliner.' }
    ]
  },
  {
    version: '1.121.1',
    date: '2026-12-29',
    items: [
      { kind: 'feat', fr: 'Le Coffre montre l’état de chaque compte : actif (avec « vu OK il y a… »), à reconnecter quand Discord a invalidé le token, ou illisible. Plus simple de voir quel compte replugger.', en: 'The vault shows each account’s state: active (with "last OK …"), reconnect needed when Discord invalidated the token, or unreadable. Easier to see which account to re-plug.' },
      { kind: 'fix', fr: 'Des comptes qui vont bien pouvaient être refusés après la restauration d’une sauvegarde sur une nouvelle installation, ou après un retour à une ancienne version. Ils sont de nouveau acceptés et leur entrée est réparée toute seule : rien à ressaisir.', en: 'Healthy accounts could be rejected after restoring a backup on a new installation, or after going back to an older version. They are accepted again and their entry repairs itself: nothing to type again.' },
      { kind: 'fix', fr: 'Un compte marqué « révoqué » retrouve son état normal dès qu’il se reconnecte.', en: 'An account marked as “revoked” goes back to normal as soon as it signs in again.' }
    ]
  },
  {
    version: '1.121.0',
    date: '2026-12-29',
    items: [
      { kind: 'fix', fr: 'Une limite de Discord, un blocage Cloudflare, une coupure réseau ou une panne de Discord ne sont plus affichés comme « token invalide ». Le compte réessaie seul après 30 s, 2 min puis 10 min, sans se reconnecter.', en: 'A Discord rate limit, a Cloudflare block, a network cut or a Discord outage is no longer shown as "invalid token". The account retries on its own after 30 s, 2 min then 10 min, without logging in again.' },
      { kind: 'fix', fr: 'Reconnecter un compte deux fois de suite n’ouvre plus deux fenêtres et ne finit plus en « Session expirée » à tort.', en: 'Reconnecting an account twice in a row no longer opens two windows or ends in a false "Session expired".' },
      { kind: 'fix', fr: 'Plus de reconnexion en boucle quand la session web rend le même token mort, et la limite de reconnexions tient même si tu coupes et rallumes un module.', en: 'No more reconnect loop when the web session hands back the same dead token, and the reconnect limit holds even if you turn a module off and on.' },
      { kind: 'fix', fr: 'Quand le renouvellement échoue, le message dit pourquoi (réseau, Cloudflare, révoquée, limite Discord).', en: 'When the renewal fails, the message says why (network, Cloudflare, revoked, Discord limit).' },
      { kind: 'fix', fr: 'Un nouveau token est vérifié auprès de Discord avant d’être enregistré, et refusé s’il appartient à un autre compte. Le token et son cookie sont enregistrés ensemble.', en: 'A new token is checked with Discord before it is saved, and refused if it belongs to another account. The token and its cookie are saved together.' },
      { kind: 'fix', fr: 'Coffre : un compte abîmé est signalé sans gêner les autres, et un token révoqué ne revient plus comme valide après une restauration.', en: 'Vault: a damaged account is flagged without affecting the others, and a revoked token no longer comes back as valid after a restore.' },
      { kind: 'fix', fr: 'Quest Farm : un refus des quêtes par Discord n’est plus présenté comme un token invalide.', en: 'Quest Farm: Discord refusing quests is no longer shown as an invalid token.' }
    ]
  },
  {
    version: '1.120.1',
    date: '2026-12-29',
    items: [
      { kind: 'fix', fr: 'Plus de tic à la fin de la voix avec Estelle et Javert sous Windows.', en: 'No more tick at the end of speech with Estelle and Javert on Windows.' },
      { kind: 'fix', fr: 'Début et fin de lecture plus doux pour toutes les voix.', en: 'Softer start and end of reading for every voice.' }
    ]
  },
  {
    version: '1.120.0',
    date: '2026-12-29',
    items: [
      { kind: 'feat', fr: 'Bot TTS : six nouvelles voix françaises gratuites, Jeanne, Lison, Odile (femmes), Robin, Gustave et Timothée (hommes), calculées sur ton ordinateur.', en: 'TTS Bot: six new free French voices, Jeanne, Lison, Odile (women), Robin, Gustave and Timothée (men), computed on your computer.' },
      { kind: 'feat', fr: 'Un seul téléchargement de 145 Mo pour les six, avec la licence Open RAIL-M à accepter. Le bot annonce « Voix générée par ordinateur » à ceux qui ne l’ont pas encore entendu, car la licence le demande.', en: 'One 145 MB download for all six, with the Open RAIL-M licence to accept. The bot announces “Voix générée par ordinateur” (computer-generated voice) to those who have not heard it yet, because the licence asks for it.' },
      { kind: 'feat', fr: 'Quatre voix verrouillées, visibles mais pas encore utilisables : Clémence et Lucien (Gradium), Vivienne HD et Rémy HD (Microsoft Azure). « Écouter » ouvre le site du fournisseur.', en: 'Four locked voices, visible but not usable yet: Clémence and Lucien (Gradium), Vivienne HD and Rémy HD (Microsoft Azure). “Listen” opens the provider’s website.' },
      { kind: 'fix', fr: 'Avec « Voix en ligne » coupée, choisir « Français » seul garde la voix locale du serveur.', en: 'With online voices turned off, choosing just “Français” keeps the server’s local voice.' },
      { kind: 'feat', fr: 'Crédits : Supertonic 3, © 2026 Supertone Inc., Open RAIL-M.', en: 'Credits: Supertonic 3, © 2026 Supertone Inc., Open RAIL-M.' }
    ]
  },
  {
    version: '1.119.0',
    date: '2026-12-29',
    items: [
      { kind: 'feat', fr: 'Bot TTS : voix française naturelle « Estelle », gratuite et calculée sur ton ordinateur ; les messages lus avec elle ne partent pas sur Internet.', en: 'TTS Bot: “Estelle”, a natural French voice, free and computed on your computer; messages read with it are not sent over the Internet.' },
      { kind: 'feat', fr: 'Bot TTS : « Javert », une voix d’homme, avec un accent anglais probable.', en: 'TTS Bot: “Javert”, a man’s voice, likely with an English accent.' },
      { kind: 'feat', fr: 'Pour l’activer : Bot Hub, « Régler » sur le Bot TTS, « Voix française naturelle », puis Télécharger (233 Mo), Écouter un essai et Choisir.', en: 'To turn it on: Bot Hub, “Configure” on TTS Bot, “Natural French voice”, then Download (233 MB), Hear a sample and Choose.' },
      { kind: 'feat', fr: 'Compte environ 640 Mo de mémoire pendant la lecture. En cas de souci, Google ou la voix de l’ordinateur prend le relais, et rien ne change si tu ne la télécharges pas.', en: 'Expect about 640 MB of memory while reading. If something goes wrong, Google or the computer’s voice takes over, and nothing changes if you do not download it.' },
      { kind: 'feat', fr: 'Voix : Pocket TTS, © Kyutai, CC BY 4.0. Sur Linux, cette voix demande Ubuntu 22.04, Debian 12 ou plus récent.', en: 'Voice: Pocket TTS, © Kyutai, CC BY 4.0. On Linux, this voice needs Ubuntu 22.04, Debian 12 or newer.' }
    ]
  },
  {
    version: '1.118.0',
    date: '2026-12-29',
    items: [
      { kind: 'feat', fr: 'Bot Hub : chaque bot a sa section Modules, avec un interrupteur par module (Gestion, Greeter, Tickets, Twitch, Bot TTS), son état réel et un bouton Régler.', en: 'Bot Hub: each bot has its own Modules section, with a switch for each module (Management, Greeter, Tickets, Twitch, TTS Bot), its real state and a Configure button.' },
      { kind: 'feat', fr: 'Les réglages du Bot TTS s’ouvrent directement sur la carte du bot.', en: 'TTS Bot settings open right on the bot’s card.' },
      { kind: 'fix', fr: 'Les pannes disent pourquoi et quoi faire : token refusé, droits manquants, annonce Twitch refusée.', en: 'Failures now say why and what to do: token rejected, missing permissions, Twitch announcement refused.' },
      { kind: 'fix', fr: 'Retirer un bot arrête tous ses modules, et le même live Twitch n’est pas annoncé une deuxième fois.', en: 'Removing a bot stops all its modules, and the same Twitch live is not announced a second time.' }
    ]
  },
  {
    version: '1.117.0',
    date: '2026-12-29',
    items: [
      { kind: 'feat', fr: 'Bot TTS : les membres tapent /help (« /aide » en français) pour savoir comment s’en servir, et ses réponses disent quoi faire ensuite.', en: 'TTS Bot: members type /help (“/aide” in French) to learn how to use it, and its replies say what to do next.' },
      { kind: 'fix', fr: 'Bot TTS : « bot » et les mots de Discord et du jeu (mdr, afk, stream…) sont mieux prononcés par les voix françaises.', en: 'TTS Bot: French voices now say “bot” and Discord and gaming words (mdr, afk, stream…) properly.' },
      { kind: 'feat', fr: 'Bot TTS : ta propre liste de prononciation pour chaque bot, avec un bouton pour écouter.', en: 'TTS Bot: your own pronunciation list for each bot, with a listen button.' }
    ]
  },
  {
    version: '1.116.1',
    date: '2026-12-29',
    items: [
      { kind: 'fix', fr: 'Bot TTS : taper /join, /leave puis /join très vite ne le fait plus repartir d’un salon occupé.', en: 'TTS Bot: typing /join, /leave then /join very fast no longer makes it walk out of a busy channel.' },
      { kind: 'fix', fr: 'Thème clair : les curseurs Vitesse et Volume du Bot TTS sont de nouveau lisibles.', en: 'Light theme: the TTS Bot Speed and Volume sliders are readable again.' },
      { kind: 'fix', fr: 'Notifications : une coupure réseau s’affiche avec un message clair au lieu de « fetch failed ».', en: 'Notifications: a network outage now shows a clear message instead of “fetch failed”.' }
    ]
  },
  {
    version: '1.116.0',
    date: '2026-12-28',
    items: [
      { kind: 'feat', fr: 'Nouveau module Bot TTS (bêta) : un de tes bots lit à voix haute, en vocal, un salon choisi, le chat du vocal et /tts. /join le fait venir, /leave le fait partir. Chaque membre choisit sa langue et sa voix, il peut rejoindre tout seul quand un membre choisi arrive, et tout se règle par serveur. Les voix en ligne viennent d’un service gratuit (Google Traduction) auquel le texte est envoyé ; tu peux les couper pour n’utiliser que celles de l’ordinateur. Pour lire les salons, active « Message Content Intent » sur ton bot.', en: 'New TTS Bot module (beta): one of your bots reads aloud, in voice, a chosen channel, the voice chat and /tts. /join brings it in, /leave sends it away. Each member picks their language and voice, it can join on its own when a chosen member arrives, and everything is set per server. Online voices come from a free service (Google Translate) that receives the text; you can turn them off to use only the computer’s voices. To read channels, enable “Message Content Intent” on your bot.' },
      { kind: 'fix', fr: 'Notifications réparées : elles partent depuis toute l’app, même fenêtre cachée. Active-les dans la page Notifications, où un bouton envoie un test.', en: 'Notifications fixed: they are sent from the whole app, even with the window hidden. Turn them on in the Notifications page, where a button sends a test.' }
    ]
  },
  {
    version: '1.115.0',
    date: '2026-12-28',
    items: [
      { kind: 'feat', fr: 'Connexion selfbot : tu te connectes une fois et ça suffit. Quand Discord invalide un token (ce qui arrive avec l’activité automatisée), l’app récupère un token frais toute seule depuis la session du compte, sans te redemander ton mot de passe, et les modules repartent sans rien faire. Garde-fou anti-boucle : si le token est tué trop vite, la reconnexion automatique se met en pause et te laisse reconnecter à la main.', en: 'Selfbot login: connect once and that is enough. When Discord invalidates a token (which happens with automated activity), the app silently mints a fresh one from the account’s session, without asking for your password, and the modules carry on by themselves. Anti-loop guard: if the token keeps dying too fast, auto-reconnect pauses and lets you reconnect by hand.' }
    ]
  },
  {
    version: '1.114.0',
    date: '2026-12-28',
    items: [
      { kind: 'feat', fr: 'Nouveaux décors de fête : Halloween, Pâques, Nouvel An et Saint-Valentin s’affichent tout seuls le jour de la fête. Noël est redessiné et passe derrière les pages.', en: 'New holiday decorations: Halloween, Easter, New Year and Valentine’s Day show up on their own on the day. Christmas has been redrawn and now sits behind the pages.' },
      { kind: 'fix', fr: 'Comptes, bots et réglages protégés contre un fichier abîmé : une copie de secours est reprise et une alerte te prévient.', en: 'Accounts, bots and settings are protected against a damaged file: a backup copy is used and an alert tells you.' },
      { kind: 'fix', fr: 'Sauvegardes : la restauration fonctionne sur une installation neuve du même compte Windows, et l’app redémarre après un import. Sur un autre PC, les tokens et autres secrets sont à ressaisir. Une sauvegarde est personnelle : ne la partage pas.', en: 'Backups: restoring works on a fresh install under the same Windows account, and the app restarts after an import. On another PC, tokens and other secrets have to be entered again. A backup is personal: do not share it.' },
      { kind: 'fix', fr: 'Les URL de webhooks et le token BlockCypher sont chiffrés.', en: 'Webhook URLs and the BlockCypher token are encrypted.' },
      { kind: 'fix', fr: 'Giveaways et rappels : une erreur passagère de Discord ne les fait plus perdre.', en: 'Giveaways and reminders: a temporary Discord error no longer loses them.' },
      { kind: 'fix', fr: 'MsgWiper demande une confirmation avant d’effacer, et les gros exports de salon utilisent beaucoup moins de mémoire.', en: 'MsgWiper asks for confirmation before deleting, and large channel exports use much less memory.' },
      { kind: 'feat', fr: 'Mon profil : se connecter ou se déconnecter de Discord renouvelle l’identifiant de l’installation.', en: 'My profile: signing in or out of Discord renews the installation’s identifier.' },
      { kind: 'fix', fr: 'À faire une fois après la mise à jour : réactive Statut programmé, Guild Tag, Scam Detector et Auto React s’ils sont éteints.', en: 'To do once after updating: turn Timed Status, Guild Tag, Scam Detector and Auto React back on if they are off.' }
    ]
  },
  {
    version: '1.113.1',
    date: '2026-12-26',
    items: [
      { kind: 'feat', fr: 'Coffre (Réglages) : on peut désormais ajouter un compte directement par « Connexion Discord » (plus besoin de coller un token), ce qui crée aussi la session durable. Chaque compte y affiche son état de session et un bouton « Reconnecter ».', en: 'Vault (Settings): you can now add an account straight via "Discord login" (no token to paste), which also creates the durable session. Each account there shows its session state and a "Reconnect" button.' }
    ]
  },
  {
    version: '1.113.0',
    date: '2026-12-26',
    items: [
      { kind: 'feat', fr: 'Connexion durable : quand tu ajoutes un compte par « Connexion Discord », la session web reste liée au compte (comme un navigateur qui ne se déconnecte jamais). Si Discord invalide le token, un bouton « Reconnecter » récupère un token frais sans te redemander ton mot de passe. Le collage de token reste disponible.', en: 'Durable login: when you add an account via "Discord login", the web session stays bound to the account (like a browser that never signs out). If Discord invalidates the token, a "Reconnect" button fetches a fresh token without asking for your password again. Pasting a token stays available.' }
    ]
  },
  {
    version: '1.112.4',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Identité client : la gateway (selfbot, badges) lit maintenant le build en direct, à la même source que les requêtes, donc les deux restent toujours synchronisés sans mise à jour manuelle du code.', en: 'Client identity: the gateway (selfbot, badges) now reads the build live, from the same source as requests, so the two always stay in sync with no manual code update.' }
    ]
  },
  {
    version: '1.112.3',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Identité client : la version et le build figés (gateway selfbot, badges) sont alignés sur le client Discord actuel, le même que celui utilisé côté requêtes. Avant, un compte pouvait annoncer deux builds différents en même temps.', en: 'Client identity: the pinned version and build (selfbot gateway, badges) now match the current Discord client, the same one used on the request side. Before, an account could present two different builds at once.' }
    ]
  },
  {
    version: '1.112.2',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Farm de quêtes : l\'empreinte du client Discord passe par la source unique (comme le hub selfbot et les badges), avec sa version et son build à jour, et le cache va dans un dossier accessible en écriture. Rien ne change dans le fonctionnement des quêtes.', en: 'Quest farm: the Discord client fingerprint now comes from the single source (like the selfbot hub and badges), with its version and build up to date, and the cache goes to a writable folder. Quest behaviour is unchanged.' }
    ]
  },
  {
    version: '1.112.1',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Modules selfbot : l\'identité du client Discord (version, build, user-agent) est regroupée à un seul endroit et mise à jour, pour le hub selfbot, les badges et le farm de quêtes.', en: 'Selfbot modules: the Discord client identity (version, build, user agent) now lives in one place and is up to date, for the selfbot hub, badges and quest farm.' },
      { kind: 'fix', fr: 'Plus aucun tiret long dans les textes affichés (journaux du bot Gestion, exports de salon, valeurs vides).', en: 'No more long dashes in displayed text (Gestion bot logs, channel exports, empty values).' }
    ]
  },
  {
    version: '1.112.0',
    date: '2026-12-25',
    items: [
      { kind: 'feat', fr: 'Déco de Noël : neige, guirlande lumineuse en haut et petit chalet sous la lune en bas, par-dessus ton thème. Dans Réglages > Apparence : Auto (seulement pendant les fêtes), Toujours ou Jamais. Se fige si tu réduis les animations.', en: 'Christmas decor: snow, a glowing garland on top and a little chalet under the moon at the bottom, over your theme. In Settings > Appearance: Auto (holidays only), Always or Never. Freezes when you reduce animations.' }
    ]
  },
  {
    version: '1.111.1',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Connexion des comptes : tous les scripts actifs sur un même compte partagent désormais UNE seule connexion (comme un vrai client), au lieu d’en ouvrir une chacun. C’était la cause des tokens qui « sautaient » quand plusieurs scripts tournaient en même temps.', en: 'Account connection: every active script on the same account now shares ONE single connection (like a real client) instead of each opening its own. This was the cause of tokens getting "dropped" when several scripts ran at once.' }
    ]
  },
  {
    version: '1.111.0',
    date: '2026-12-25',
    items: [
      { kind: 'feat', fr: 'Profil : tu peux maintenant écrire une petite bio sur ta page Mon profil (filtrée, sans lien). L’avatar et la bannière restent ceux de ton Discord.', en: 'Profile: you can now write a short bio on your My profile page (filtered, no links). Avatar and banner still come from your Discord.' },
      { kind: 'fix', fr: 'Présence allégée côté serveur pour rester bien sous les quotas (l’app signale son ouverture pour apparaître en ligne tout de suite).', en: 'Lighter server-side presence to stay well under quota (the app flags its launch so you appear online right away).' }
    ]
  },
  {
    version: '1.110.0',
    date: '2026-12-25',
    items: [
      { kind: 'feat', fr: 'Modération : les comptes, installations, IP ou appareils bannis n’accèdent plus aux services en ligne. Un identifiant anonyme de l’appareil (un hash, jamais l’identifiant réel) est envoyé à cette seule fin, et c’est indiqué clairement dans Mon profil.', en: 'Moderation: banned accounts, installs, IPs or devices can no longer reach the online services. An anonymous device id (a hash, never the real id) is sent for this only, and it is clearly stated in My profile.' },
      { kind: 'feat', fr: 'Panneau admin : bannir ou débannir directement depuis l’app (compte, install, IP, appareil), en plus des commandes du bot.', en: 'Admin panel: ban or unban right from the app (account, install, IP, device), on top of the bot commands.' }
    ]
  },
  {
    version: '1.109.0',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Sécurité renforcée : la fenêtre tourne maintenant en bac à sable (sandbox) et ne peut plus être détournée vers une page externe. Rien ne change pour toi à l’usage.', en: 'Hardened security: the window now runs sandboxed and can no longer be navigated away to an external page. Nothing changes for you day to day.' }
    ]
  },
  {
    version: '1.108.0',
    date: '2026-12-25',
    items: [
      { kind: 'feat', fr: 'Coffre : on peut maintenant modifier le token d’un compte existant (bouton crayon) sans le supprimer et le recréer. Le pseudo, le cookie et les réglages sont conservés.', en: 'Vault: you can now edit an existing account\'s token (pencil button) without deleting and re-adding it. The username, cookie and settings are kept.' }
    ]
  },
  {
    version: '1.107.0',
    date: '2026-12-25',
    items: [
      { kind: 'fix', fr: 'Planificateur : deux messages ne partent plus jamais en même temps. Un délai aléatoire de 30 à 60 s est maintenant imposé entre chaque envoi, pour tous les comptes, même quand plusieurs tâches tombent à la même heure. Impossible d’en faire un outil de spam.', en: 'Scheduler: two messages never go out at the same instant anymore. A random 30 to 60 s delay is now enforced between every send, across all accounts, even when several tasks share the same time. It cannot be used as a spam tool.' }
    ]
  },
  {
    version: '1.105.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Site web de présentation en ligne : kda-sparkle.github.io/darling. Une page claire pour faire découvrir Darling et le partager, avec tous les téléchargements (Windows, Linux, Android, iPhone). L’app web mobile vit désormais sur /app.', en: 'Online landing page: kda-sparkle.github.io/darling. A clean page to showcase Darling and share it, with every download (Windows, Linux, Android, iPhone). The mobile web app now lives at /app.' }
    ]
  },
  {
    version: '1.104.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'iPhone / web : l’app mobile s’installe maintenant en PWA, sans App Store ni compte Apple. Sur iPhone : Safari > Partager > « Sur l’écran d’accueil ». L’appairage se fait en collant le code copié depuis le PC (le scan caméra reste pour l’app Android installée).', en: 'iPhone / web: the mobile app now installs as a PWA, no App Store or Apple account. On iPhone: Safari > Share > "Add to Home Screen". Pairing is done by pasting the code copied from the PC (camera scan stays for the installed Android app).' }
    ]
  },
  {
    version: '1.103.2',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Linux : Darling est maintenant disponible pour Linux. AppImage (toutes distros, se met à jour tout seul), .deb (Debian / Ubuntu / Mint) et .pacman (Arch / Manjaro), attachés à chaque version.', en: 'Linux: Darling is now available on Linux. AppImage (any distro, self-updating), .deb (Debian / Ubuntu / Mint) and .pacman (Arch / Manjaro), attached to every release.' }
    ]
  },
  {
    version: '1.103.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Gestion : console de commandes dans le tableau de bord. Lance N’IMPORTE QUELLE commande du bot depuis l’app, dans le salon de ton choix, avec les droits du propriétaire, plus une liste de toutes les commandes cherchable (sans accents) et cliquable.', en: 'Server Manager: a command console in the dashboard. Run ANY bot command from the app, in a channel of your choice, with owner rights, plus a searchable (accent-free) clickable list of every command.' },
      { kind: 'feat', fr: 'Mobile : la même console de commandes Gestion est dispo depuis le téléphone, pour tout piloter à distance.', en: 'Mobile: the same Server Manager command console is available from the phone, to drive everything remotely.' },
      { kind: 'feat', fr: 'Gestion : embeds encore plus lisibles, moins compacts. Les réponses ont un titre clair (Terminé / Refusé / À noter), et les logs (message supprimé/édité, serveur, rôle, salon, membre) s’affichent en colonnes avec l’avatar du bot et une miniature.', en: 'Server Manager: roomier, clearer embeds. Replies get a clear header (Done / Refused / Note), and logs (message deleted/edited, server, role, channel, member) show in columns with the bot avatar and a thumbnail.' }
    ]
  },
  {
    version: '1.102.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Gestion : les réponses des commandes et les logs sont maintenant de beaux embeds soignés (couleur selon le résultat, pied de page, horodatage), avec repli en texte si le bot n’a pas la permission d’embed.', en: 'Server Manager: command replies and logs are now tidy embeds (colour by result, footer, timestamp), with a plain-text fallback if the bot lacks Embed permission.' },
      { kind: 'feat', fr: 'Gestion : vrai tableau de bord par serveur, TOUS les réglages sont éditables (antispam/antilink compteurs, poids et paliers de sanctions, antiraid complet avec punition et seuils par protection, blacklist-rank, liste blanche, rôles pingés, logs + exclusions, noderank, salons images, autopublish, auto-suppression, arrivée/départ avec rôles et MP).', en: 'Server Manager: a real per-server dashboard where EVERY setting is editable (antispam/antilink counters, strike weights and punishment ladder, full antiraid with per-protection action and thresholds, blacklist-rank, whitelist, pinged roles, logs + exclusions, noderank, image-only channels, autopublish, command auto-delete, join/leave with roles and DM).' }
    ]
  },
  {
    version: '1.101.2',
    date: '2026-12-24',
    items: [
      { kind: 'fix', fr: 'Skin secret : l’icône de la fenêtre et de la barre des tâches change bien en direct au changement de skin (le mauvais format d’icône était passé, l’app l’ignorait).', en: 'Secret skin: the window and taskbar icon now actually swaps live when you change skin (the wrong icon format was passed, so it was ignored).' },
      { kind: 'fix', fr: 'Accueil et barre latérale : les modules favoris sont triés par ordre alphabétique.', en: 'Home and sidebar: favourite modules are sorted alphabetically.' }
    ]
  },
  {
    version: '1.101.1',
    date: '2026-12-24',
    items: [
      { kind: 'fix', fr: 'Astral (1 sur 1 milliard) : plus de « carré qui tourne » (les rayons sont contenus dans un disque), et le fond d’ambiance d’un autre thème ne se superpose plus par-dessus.', en: 'Astral (1 in a billion): no more "spinning square" (the rays are masked to a disc), and another theme\u2019s ambient backdrop no longer stacks over it.' },
      { kind: 'fix', fr: 'Changer de skin secret met à jour l’icône de l’app (fenêtre + barre des tâches) tout de suite, sans redémarrer.', en: 'Switching secret skin updates the app icon (window + taskbar) right away, no restart.' }
    ]
  },
  {
    version: '1.101.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Skins secrets : chaque palier a enfin SON propre thème (couleurs, police et fond d’écran animé) au lieu de reprendre yandere/crimson. Le 1 sur 500k = « Rose Noire » (pétales qui tombent, police Cinzel), le 1 sur 1 milliard = « Astral » (cosmos doré/violet retravaillé, police Michroma).', en: 'Secret skins: each tier finally has ITS OWN theme (colours, font and animated wallpaper) instead of reusing yandere/crimson. 1-in-500k = "Rose Noire" (falling petals, Cinzel font), 1-in-a-billion = "Astral" (reworked gold/violet cosmos, Michroma font).' },
      { kind: 'fix', fr: 'Corrige la superposition de deux fonds d’écran quand un skin secret et un thème se mélangeaient : un seul fond s’affiche désormais.', en: 'Fixes two wallpapers stacking when a secret skin and a theme mixed: only one backdrop shows now.' }
    ]
  },
  {
    version: '1.100.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'À propos : les dons sont en place. Ko-fi et PayPal cliquables, plus un bloc crypto avec 9 adresses (BTC, ETH/EVM, SOL, TRX, XRP, ADA, LTC, DOGE, ATOM), chacune avec bouton « Copier » et QR code à scanner.', en: 'About: donations are live. Clickable Ko-fi and PayPal, plus a crypto block with 9 addresses (BTC, ETH/EVM, SOL, TRX, XRP, ADA, LTC, DOGE, ATOM), each with a Copy button and a scannable QR code.' }
    ]
  },
  {
    version: '1.99.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Liaison téléphone : nouveau relais Darling, bien plus stable que l’ancien relais public (la connexion ne lâchait qu’une fois sur dix). Toujours chiffré de bout en bout. Ré-appaire ton téléphone pour passer dessus.', en: 'Phone link: a new Darling relay, far steadier than the old public one (the link used to work about one time in ten). Still end-to-end encrypted. Re-pair your phone to move onto it.' }
    ]
  },
  {
    version: '1.98.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Classement : cinq classements au choix (temps en ligne, bots, selfbots, quêtes, ancienneté), toujours anonymes.', en: 'Leaderboard: five boards to pick from (online time, bots, selfbots, quests, longest member), still anonymous.' },
      { kind: 'fix', fr: 'Mobile : la mise à jour automatique fonctionne enfin (le téléphone suivait les redirections GitHub de travers et restait bloqué sur une vieille version).', en: 'Mobile: auto-update finally works (the phone mishandled GitHub redirects and stayed stuck on an old version).' }
    ]
  },
  {
    version: '1.97.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Secret : le palier « 1 sur 1 milliard » a maintenant son propre fond d’écran, une scène cosmique animée (cœur de supernova, nébuleuses, pluie d’étoiles filantes).', en: 'Secret: the "1 in a billion" tier now has its own wallpaper, an animated cosmic scene (supernova core, nebulae, shooting stars).' },
      { kind: 'fix', fr: 'Profil : la bannière ne passe plus devant la photo de profil.', en: 'Profile: the banner no longer sits in front of the avatar.' },
      { kind: 'fix', fr: 'Barre de défilement redessinée partout : plus fine, flottante et arrondie au lieu de carrée.', en: 'Scrollbar redrawn everywhere: thinner, floating and rounded instead of square.' },
      { kind: 'fix', fr: 'Barre latérale : l’étoile « épingler » ne chevauche plus le badge « token ».', en: 'Sidebar: the pin star no longer overlaps the "token" badge.' }
    ]
  },
  {
    version: '1.96.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Mobile : pilote l’Auto-Bump depuis le téléphone. Chaque compte liste ses bumps avec le salon visé ; tu peux changer le délai, activer/mettre en pause, bumper tout de suite ou supprimer. La création d’un bump reste sur le PC (elle a besoin de parcourir les salons et les commandes).', en: 'Mobile: drive Auto-Bump from the phone. Each account lists its bumps with the target channel; you can change the interval, enable/pause, bump now or delete. Creating a bump stays on the PC (it needs to browse channels and commands).' }
    ]
  },
  {
    version: '1.95.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Mobile : quand une icône secrète rare est active sur le PC, le téléphone affiche la même photo dans l’en-tête de l’accueil (synchronisée via la liaison).', en: 'Mobile: when a rare secret icon is active on the PC, the phone shows the same portrait in the home header (synced over the link).' }
    ]
  },
  {
    version: '1.94.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Secret : une nouvelle icône ultra-rare (1 sur 500 000) peut apparaître au lancement, en plus de celle à 1 sur un milliard. Une fois débloquée, tu choisis dans les réglages laquelle afficher : chaque skin change l’icône de l’app (fenêtre, barre des tâches, raccourci) et habille l’app de son propre thème.', en: 'Secret: a new ultra-rare icon (1 in 500,000) can appear on launch, alongside the 1-in-a-billion one. Once unlocked, you pick in Settings which to show: each skin swaps the app icon (window, taskbar, shortcut) and dresses the app in its own theme.' }
    ]
  },
  {
    version: '1.93.0',
    date: '2026-12-24',
    items: [
      { kind: 'fix', fr: 'Mobile : le contenu ne passe plus sous la barre de navigation ni sous le bouton accueil du téléphone. L’app respecte maintenant les zones sûres de l’écran sur tous les appareils.', en: 'Mobile: content no longer slides under the phone’s navigation bar or home button. The app now respects the screen’s safe areas on every device.' },
      { kind: 'feat', fr: 'Mobile : nouvel accueil avec un en-tête de bienvenue et l’état de connexion au PC, dans le même esprit que l’accueil de l’app PC.', en: 'Mobile: new home with a welcome header and the PC connection state, in the same spirit as the desktop home.' }
    ]
  },
  {
    version: '1.92.1',
    date: '2026-12-24',
    items: [
      { kind: 'fix', fr: 'Mobile : corrige le PC affiché à tort « hors ligne » (l’app se reconnecte maintenant toute seule au lieu de rester bloquée) et le faux « pas de connexion internet » qui persistait après une coupure passagère.', en: 'Mobile: fixed the PC wrongly shown as "offline" (the app now reconnects on its own instead of getting stuck) and the false "no internet" that lingered after a brief hiccup.' }
    ]
  },
  {
    version: '1.92.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Profil : classement Top 10 anonyme (par temps passé, avec un pseudo aléatoire pour chacun, nb de selfbots/bots), nombre de personnes en ligne affiché sur l’accueil, et côté admin un panneau de recherche d’utilisateurs (au lieu de charger toute la base).', en: 'Profile: anonymous Top 10 leaderboard (by time spent, with a random name for everyone, selfbot/bot counts), live online count on the Home, and an admin user search panel (instead of loading the whole base).' },
      { kind: 'fix', fr: 'Profil : correction de l’affichage de la photo et de la bannière qui se chevauchaient.', en: 'Profile: fixed the avatar and banner overlapping.' }
    ]
  },
  {
    version: '1.91.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Nouvelle page « Mon profil » : connecte ton compte Discord (en un clic, via Discord, sans mot de passe ni token) pour afficher ta photo et ta bannière Discord, tes badges, ta date d’arrivée et ton temps total passé sur l’app. Une présence anonyme (activable/désactivable) indique juste que l’app tourne. Les administrateurs voient en plus des statistiques et peuvent attribuer des badges.', en: 'New "My profile" page: link your Discord account (one click, via Discord, no password or token) to show your Discord avatar and banner, your badges, your join date and your total time in the app. An anonymous presence (toggleable) just signals the app is running. Administrators also get stats and can award badges.' }
    ]
  },
  {
    version: '1.90.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Mobile : le Planificateur est pilotable depuis le téléphone. Nouvel onglet « Planif. » : tu vois tous les envois programmés, tu peux les activer/couper, les lancer tout de suite, les supprimer, les dupliquer, et en créer de nouveaux (compte, salon ou personne, message, date/heure ou quotidien ou toutes les N minutes). Le PC reste l’hôte qui envoie, à son horloge.', en: 'Mobile: the Scheduler is controllable from the phone. New "Schedule" tab: see every scheduled send, turn them on/off, run them now, delete them, duplicate them, and create new ones (account, channel or person, message, date/time or daily or every N minutes). The PC stays the host that sends, on its clock.' }
    ]
  },
  {
    version: '1.89.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Planificateur : bouton « Dupliquer » sur chaque envoi. Il rouvre le formulaire pré-rempli en nouvel envoi (ton message est gardé), tu changes juste ce que tu veux (l’heure, le destinataire) et tu enregistres. La date « une fois » est remise à zéro pour que tu choisisses une nouvelle heure.', en: 'Scheduler: a "Duplicate" button on each job. It reopens the form pre-filled as a new job (your message is kept), you change only what you want (the time, the recipient) and save. The one-time date is cleared so you pick a fresh time.' }
    ]
  },
  {
    version: '1.88.0',
    date: '2026-12-24',
    items: [
      { kind: 'feat', fr: 'Planificateur (selfbot) : on peut maintenant programmer un message vers une personne en DM, pas seulement vers un salon. Choisis « Une personne (DM) », colle l’ID du membre, et le DM s’ouvre tout seul à l’envoi. Rappel : l’envoi se fait à la date et l’heure de ton PC, tant que Darling est ouvert.', en: 'Scheduler (selfbot): you can now schedule a message to a person in DM, not just to a channel. Pick "A person (DM)", paste the member ID, and the DM opens on its own at send time. Reminder: sending happens at your PC date and time, while Darling is open.' }
    ]
  },
  {
    version: '1.85.0',
    date: '2026-12-23',
    items: [
      { kind: 'feat', fr: 'Page « À propos » enrichie : des courbes en direct pour la mémoire vive et la charge du processeur (avec le pourcentage), et la liste de TOUS les disques (chaque lecteur avec sa jauge, son utilisé/total et son espace libre), au lieu du seul disque de données.', en: 'Richer "About" page: live curves for memory and CPU load (with the percentage), and a list of ALL drives (each with its own meter, used/total and free space), instead of just the data volume.' },
      { kind: 'feat', fr: 'Serveur Discord branché dans la page « À propos ».', en: 'Discord server wired into the "About" page.' }
    ]
  },
  {
    version: '1.84.0',
    date: '2026-12-23',
    items: [
      { kind: 'feat', fr: 'Nouvelle page « À propos » (dans la barre latérale, sous Réglages) : un moniteur système en direct (mémoire vive, stockage, processeur, versions, temps de marche), les liens du projet (yandere.eu, GitHub, valyrix.eu, serveur Discord) et une section pour soutenir le projet (Ko-fi, PayPal, crypto).', en: 'New "About" page (in the sidebar, under Settings): a live system monitor (memory, storage, processor, versions, uptime), the project links (yandere.eu, GitHub, valyrix.eu, Discord server) and a section to support the project (Ko-fi, PayPal, crypto).' }
    ]
  },
  {
    version: '1.83.0',
    date: '2026-12-22',
    items: [
      { kind: 'feat', fr: 'Recherche de modules insensible aux accents : la barre latérale, le tableau de bord et la palette de commandes (Ctrl+K) trouvent maintenant un module même sans les accents (« modele » trouve « Modèle », « echo » trouve « Écho »).', en: 'Accent-insensitive module search: the sidebar, the dashboard and the command palette (Ctrl+K) now find a module even without the accents ("modele" finds "Modèle", "echo" finds "Écho").' },
      { kind: 'feat', fr: 'Modules triés par ordre alphabétique dans chaque section (barre latérale, tableau de bord et palette). Si tu as réordonné les modules à la main dans le Gestionnaire de modules, ton ordre reste prioritaire.', en: 'Modules sorted alphabetically within each section (sidebar, dashboard and palette). If you reordered modules by hand in the Module Manager, your order still takes priority.' }
    ]
  },
  {
    version: '1.82.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Nouveau thème « Clair » : une interface lumineuse (panneaux blancs, page gris très clair, encre sombre) pour qui préfère le jour. Optionnel, à choisir dans Réglages ou la palette de commandes ; le thème sombre reste par défaut. Première passe, dis-moi si un écran a besoin d\'un ajustement.', en: 'New "Light" theme: a bright interface (white panels, very light gray page, dark ink) for those who prefer daytime. Optional, pick it in Settings or the command palette; the dark theme stays the default. First pass, tell me if any screen needs a tweak.' }
    ]
  },
  {
    version: '1.81.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Stats : temps passé en vocal, par compte et par serveur. Le suivi compte la durée de chaque session vocale (affichée en 38s / 47m / 2h14), avec sa propre tuile « Temps en vocal » et une colonne dans l\'export CSV. Laissé à part des compteurs pour ne pas fausser le total ni le classement.', en: 'Stats: voice time, per account and per server. Tracking now measures how long each voice session lasts (shown as 38s / 47m / 2h14), with its own "Voice time" tile and a column in the CSV export. Kept apart from the counts so it does not skew the total or the ranking.' }
    ]
  },
  {
    version: '1.80.0',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Loggers : ouvrir un salon ne remplit plus les logs de fausses modifications. Discord rafraîchit alors les aperçus de liens des anciens messages, et ces rafraîchissements étaient pris pour des éditions (messages, MP, activité de serveur et de membre). Le suivi de profil ne signale plus de faux changement d’avatar.', en: 'Loggers: opening a channel no longer fills the logs with false edits. Discord refreshes the link previews of old messages at that moment, and those refreshes were taken for edits (messages, DMs, server and user activity). The profile tracker no longer reports false avatar changes.' },
      { kind: 'feat', fr: 'Loggers de MP et de réactions : option « Ignorer les bots », activée par défaut, aussi réglable depuis le téléphone.', en: 'DM and reaction loggers: "Skip bots" option, on by default, also available from the phone.' },
      { kind: 'feat', fr: 'Loggers : les erreurs disent ce qui ne va pas (webhook supprimé, accès refusé, limite Discord, réseau, bug interne) au lieu d’être ignorées, et une erreur répétée ne s’affiche qu’une fois par minute.', en: 'Loggers: errors now say what is wrong (deleted webhook, access denied, Discord limit, network, internal bug) instead of being ignored, and a repeated error shows at most once a minute.' }
    ]
  },
  {
    version: '1.79.2',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'La fenêtre rouvre là où tu l\'avais laissée (taille, position et même écran), y compris après une mise à jour automatique. Fini la fenêtre qui revient se mettre sur l\'écran principal. Si l\'écran d\'avant n\'est plus branché, elle se recentre.', en: 'The window reopens where you left it (size, position, and even which monitor), including after an auto-update. No more window jumping back to the primary screen. If that monitor is gone, it re-centers.' }
    ]
  },
  {
    version: '1.79.1',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'App mobile : les lignes « En marche » et « Dernières activités » du home sont cliquables, elles ouvrent directement l\'onglet concerné (Bots ou Selfbot).', en: 'Mobile app: the "Running" and "Recent activity" rows on the home are tappable, jumping straight to the matching tab (Bots or Selfbot).' }
    ]
  },
  {
    version: '1.79.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'App mobile : flux « Dernières activités » sur l\'accueil. Dès qu\'un bot ou un module s\'active, se désactive, se connecte, tombe en erreur ou se déconnecte, ça apparaît sur le téléphone avec l\'heure. Le PC tient un petit journal des derniers changements (rien de secret, juste le nom et le type de changement).', en: 'Mobile app: a "Recent activity" feed on the home screen. The moment a bot or module turns on, turns off, connects, errors or disconnects, it shows on the phone with the time. The PC keeps a short log of the latest changes (nothing secret, just the name and the kind of change).' }
    ]
  },
  {
    version: '1.78.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Planificateur : nouveau type « Rappel ». Une notification s\'affiche sur ton PC à l\'heure choisie, une fois, chaque jour ou toutes les N minutes. Aucun compte n\'est nécessaire et rien n\'est envoyé sur Discord. Darling doit être ouvert.', en: 'Scheduler: new "Reminder" type. A notification appears on your PC at the time you pick, once, daily or every N minutes. No account is needed and nothing is sent to Discord. Darling has to be open.' }
    ]
  },
  {
    version: '1.77.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'App mobile : vrai écran d\'accueil. Chaque hub (Selfbot, Modules, Bots) affiche une pastille d\'état en direct, le Server Manager apparaît avec le nombre de serveurs gérés, et « En marche » est plafonné avec un « +N de plus » pour rester lisible.', en: 'Mobile app: a real home screen. Each hub (Selfbot, Modules, Bots) shows a live status dot, the Server Manager appears with its managed-server count, and "Running" is capped with a "+N more" so it stays readable.' },
      { kind: 'feat', fr: 'App mobile : micro-animations. Transition d\'entrée douce au changement d\'onglet et retours au toucher plus francs (respecte « animations réduites »).', en: 'Mobile app: micro-animations. A gentle entrance when switching tabs and crisper press feedback (honours "reduce motion").' }
    ]
  },
  {
    version: '1.76.3',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Thème Obsidian : vrai trou noir refait selon la physique de Schwarzschild (trajectoire des photons intégrée en u=1/r, équation de Binet). On obtient enfin un véritable anneau de photons, le disque qui s\'enroule par-dessus comme dans Interstellar, et l\'assombrissement Doppler (un côté plus lumineux). Petite sphère noire, long anneau lumineux, étoiles déformées autour.', en: 'Obsidian theme: the black hole is rebuilt on real Schwarzschild physics (photon path integrated in u=1/r, Binet equation). You finally get a genuine photon ring, the disk wrapping over the top like Interstellar, and Doppler beaming (one side brighter). Small black sphere, long glowing ring, bent stars around it.' }
    ]
  },
  {
    version: '1.76.2',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Thème Obsidian : sphère noire (horizon) rétrécie et disque rapproché puis étendu, pour un anneau de lumière plus long et plus marqué autour d\'un petit trou noir.', en: 'Obsidian theme: smaller black sphere (horizon) with the disk pulled in and extended, for a longer, bolder ring of light around a small black hole.' }
    ]
  },
  {
    version: '1.76.1',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Thème Obsidian : trou noir rapetissé (caméra reculée, champ élargi) pour qu\'on voie bien la forme complète, l\'ombre, le disque et l\'anneau d\'étoiles déformées, au lieu du disque qui remplissait tout l\'écran.', en: 'Obsidian theme: the black hole is smaller now (camera pulled back, wider field) so you can actually read the whole shape, the shadow, the disk and the ring of bent stars, instead of the disk filling the screen.' }
    ]
  },
  {
    version: '1.76.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Ciels de thème passés en rendu temps réel, bien plus cinématographiques. Obsidian : un vrai trou noir géant calculé image par image (lentille gravitationnelle, anneau d\'Einstein d\'étoiles étirées, disque d\'accrétion turbulent avec dégradé de température et effet Doppler). Minuit : une lune sculptée (cratères, mers, assombrissement du limbe) sur un champ d\'étoiles en parallaxe avec Voie lactée et étoiles filantes. Crimson : une éclipse rouge sang avec couronne vivante, halo qui respire et braises montantes. Cyber : soleil néon tranché et grille en perspective qui file vers l\'horizon avec pluie digitale. Tout se fige en une image fixe si « réduire les animations » est actif, et se met en pause quand la fenêtre est masquée.', en: 'Theme skies rebuilt as real-time rendering, far more cinematic. Obsidian: a genuine giant black hole computed frame by frame (gravitational lensing, an Einstein ring of smeared stars, a turbulent accretion disk with a temperature gradient and Doppler beaming). Midnight: a sculpted moon (craters, maria, limb darkening) over a parallax starfield with a milky-way band and shooting stars. Crimson: a blood-red eclipse with a living corona, a breathing halo and rising embers. Cyber: a sliced neon sun and a perspective grid racing to the horizon with digital rain. Everything freezes to a still frame when "reduce motion" is on, and pauses while the window is hidden.' }
    ]
  },
  {
    version: '1.75.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Chaque thème a désormais son ciel animé en arrière-plan : Obsidian ouvre un trou noir (disque d\'accrétion en rotation, anneau de photons et étoiles aspirées en spirale), Minuit révèle une lune et un champ d\'étoiles scintillantes avec quelques étoiles filantes, Crimson fait lever un soleil rouge sang qui respire lentement, et Cyber déroule une grille néon en perspective avec pluie digitale. Tout se calme si « réduire les animations » est activé.', en: 'Every theme now has its own animated sky in the background: Obsidian opens a black hole (spinning accretion disk, photon ring and stars spiralling in), Midnight reveals a moon and a twinkling starfield with the odd shooting star, Crimson raises a slow-breathing blood-red sun, and Cyber rolls out a neon perspective grid with digital rain. All of it calms down when "reduce motion" is on.' }
    ]
  },
  {
    version: '1.74.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : listes modifiables depuis le téléphone, par compte, pour 5 modules de plus. Giveaways (mots-clés, mots à éviter, serveurs et salons autorisés), honeypot (salons pièges, membres et rôles épargnés), réaction auto (emojis et salons autorisés), transfert de GIF (salons ignorés) et fermeture de MP (personnes visées).', en: 'Mobile: lists you can edit from the phone, per account, for 5 more modules. Giveaways (keywords, words to avoid, allowed servers and channels), honeypot (trap channels, spared members and roles), auto react (emojis and allowed channels), GIF forward (ignored channels) and DM closer (targeted people).' }
    ]
  },
  {
    version: '1.73.1',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Mobile (listes) : ajouter ou retirer un élément depuis le téléphone ne raccourcit plus jamais une liste plus longue que la limite du champ, et un ajout sur une liste pleine est refusé proprement au lieu de rogner la liste. Les très longues listes passent aussi mieux dans le lien (le transport accepte des instantanés plus gros).', en: 'Mobile (lists): adding or removing an item from the phone no longer shortens a list that is longer than the field cap, and adding to a full list is cleanly refused instead of trimming it. Very long lists also travel better over the link (the transport accepts larger snapshots).' }
    ]
  },
  {
    version: '1.73.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Loggers : nouveau « Journal de diagnostic » (option, désactivé par défaut). Quand il est activé, le logger explique dans ses logs POURQUOI chaque évènement est gardé ou ignoré (hors cible/serveur non surveillé, auteur bot, ton propre message, contenu inchangé, présence throttlée…). Branché sur le suivi de statut, le journal des messages (selfbot) et le Server Manager (commande `messagelog verbose on/off`). Pratique pour comprendre un comportement bizarre sans deviner.', en: 'Loggers: new "Diagnostic log" option (off by default). When on, the logger explains in its logs WHY each event is kept or skipped (off-target / unwatched server, bot author, your own message, unchanged content, throttled presence…). Wired on the status tracker, the selfbot message log and the Server Manager (`messagelog verbose on/off` command). Handy to understand odd behaviour without guessing.' }
    ]
  },
  {
    version: '1.72.0',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Mobile : les listes de réglages s’éditent désormais élément par élément. Ajouter ou retirer un élément depuis le téléphone ne réécrit plus toute la liste, donc si tu modifies la même liste sur le PC en même temps (par exemple une liste blanche de salons protégés), plus rien n’est écrasé par mégarde.', en: 'Mobile: list settings are now edited one item at a time. Adding or removing an item from the phone no longer rewrites the whole list, so if you change the same list on the PC at the same time (for example a protected-channel whitelist), nothing gets clobbered by accident.' }
    ]
  },
  {
    version: '1.71.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : ajoute et retire des éléments dans les listes de 8 modules de plus, compte par compte. Membres suivis (suivi de profil, activité d’un membre), serveurs et salons surveillés (lecture des mentions, Steam Key Redeemer, réponse aux tickets, journal des messages, journal des réactions), serveurs ignorés (activité d’un membre) et salons à ne jamais toucher (effaceur de messages).', en: 'Mobile: add and remove items in the lists of 8 more modules, per account. Tracked members (profile tracker, user activity), watched servers and channels (ping reader, Steam Key Redeemer, ticket reply, message logger, reaction logger), ignored servers (user activity) and channels never touched (message wiper).' }
    ]
  },
  {
    version: '1.70.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : les réglages en liste se modifient maintenant depuis le téléphone (ajout/suppression d’éléments), en plus des interrupteurs, nombres, textes et choix. Premier branché : le suivi de statut (Status Tracker) peut gérer la liste des membres suivis depuis le tel. Les autres modules à listes suivront.', en: 'Mobile: list settings can now be edited from the phone (add/remove items), on top of toggles, numbers, texts and choices. First wired: Status Tracker can manage its tracked-members list from the phone. More list modules will follow.' }
    ]
  },
  {
    version: '1.69.1',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Server Manager (journal des messages) : plus de spam quand on ouvre un salon. Les messages des bots ne sont plus journalisés à l’édition (leurs cartes se mettent à jour au chargement du salon, ce qui créait un flot de « Message édité »), et les suppressions ne produisent plus d’entrées « inconnu » : seules les suppressions de messages réellement vus sont journalisées.', en: 'Server Manager (message log): no more spam when opening a channel. Bot messages are no longer logged on edit (their cards update as the channel loads, which flooded "Message edited"), and deletions no longer produce "unknown" entries: only deletions of messages actually seen are logged.' },
      { kind: 'fix', fr: 'Server Manager : la commande pour faire quitter un serveur au bot s’appelle désormais `serverleave <id>` (elle entrait en conflit avec les réglages du message d’au revoir `leave`, et ne fonctionnait donc pas).', en: 'Server Manager: the command to make the bot leave a server is now `serverleave <id>` (it collided with the `leave` goodbye-message settings and therefore did nothing).' }
    ]
  },
  {
    version: '1.69.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : réglages depuis le téléphone, par compte, pour 16 modules de plus : suppression auto, ami auto, réaction auto, répondeur auto, bibliothèque de commandes, fermeture de MP, journal de MP, purge de MP, export de salon, profil, ghost ping, transfert de GIF, giveaways, clonage de serveur, tag de serveur et honeypot. Seuls les réglages simples passent sur le téléphone, les listes restent sur le PC.', en: 'Mobile: phone settings, per account, for 16 more modules: auto delete, auto friend, auto react, auto responder, command library, DM closer, DM logger, DM purge, channel dump, profile, ghost ping, GIF forward, giveaways, server clone, server tag and honeypot. Only simple settings are on the phone, lists stay on the PC.' }
    ]
  },
  {
    version: '1.68.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : régler la Présence (Rich Presence) depuis le téléphone, par compte. Type d’activité, nom, URL, détails/état, statut, minuteur (chrono affiché sur la carte), ID d’application, images + textes, compteur de groupe et les deux boutons. Les dates manuelles du minuteur restent réglées sur le PC.', en: 'Mobile: tune Rich Presence from the phone, per account. Activity type, name, URL, details/state, status, timer (elapsed clock on the card), application id, images + texts, party counter and both buttons. The manual timer dates stay set on the PC.' }
    ]
  },
  {
    version: '1.67.0',
    date: '2026-12-21',
    items: [
      { kind: 'feat', fr: 'Mobile : 18 modules de plus se règlent depuis le téléphone, compte par compte : collecteur d’IDs, journal des messages, effaceur de messages, lecture des mentions, nettoyage de confidentialité, pseudo aléatoire, journal des réactions, détecteur d’arnaques, activité serveur, garde des sessions, suivi des statuts, Steam Key Redeemer, réponse aux tickets, statut programmé, activité d’un membre, OwO farm, gestion vocale et bienvenue. Seuls les réglages simples (interrupteurs, nombres, textes, choix) sont sur le téléphone ; les listes restent sur la page PC.', en: 'Mobile: 18 more modules can be set up from the phone, per account: ID collector, message logger, message wiper, ping reader, privacy sweep, random nickname, reaction logger, scam detector, server activity, session guard, status tracker, Steam Key Redeemer, ticket reply, timed status, user activity, OwO farm, voice manager and welcome. Only simple settings (switches, numbers, texts, choices) are on the phone; lists stay on the PC page.' }
    ]
  },
  {
    version: '1.66.1',
    date: '2026-12-21',
    items: [
      { kind: 'fix', fr: 'Mobile : les réglages envoyés depuis le téléphone sont désormais vérifiés et ajustés avant d’être appliqués (nombres gardés dans leurs bornes, textes tronqués à la bonne longueur, valeurs invalides refusées), pour ne jamais abîmer la configuration d’un module.', en: 'Mobile: settings sent from the phone are now validated and adjusted before being applied (numbers kept within bounds, texts capped, invalid values refused), so a module’s configuration can never be corrupted.' }
    ]
  },
  {
    version: '1.66.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Mobile : régler les modules selfbot depuis le téléphone, par compte. Chaque module peut décrire ses réglages (interrupteurs, nombres, textes, listes de choix) ; le téléphone les affiche alors sous « Réglages » de chaque compte, sous le module. Premier module branché : AFK (sous-texte, MP seulement, délais, statut pendant/au retour, relai webhook). Les autres modules s’ajouteront au fil de l’eau.', en: 'Mobile: tune the selfbot modules from the phone, per account. Each module can describe its settings (toggles, numbers, texts, choice lists); the phone then shows them under each account’s "Settings", below the module. First module wired: AFK (subtext, DMs only, delays, status while/after away, webhook relay). More modules will follow.' }
    ]
  },
  {
    version: '1.65.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Mobile : régler la présence des bots depuis le téléphone. Dans l’onglet Bots, nouvelle section « Présence des bots » : statut (en ligne / absent / ne pas déranger / invisible), activité (joue / regarde / écoute / stream + texte, et l’URL pour le stream), et renommer le bot. Un interrupteur « Garder les bots en ligne » rappelle que la présence ne s’affiche que lorsqu’il est actif. L’avatar et la bannière restent sur le PC (il faut choisir un fichier).', en: 'Mobile: set the bots’ presence from the phone. In the Bots tab, a new "Bot presence" section: status (online / idle / do not disturb / invisible), activity (playing / watching / listening / streaming + text, and the URL for streaming), and renaming the bot. A "Keep bots online" switch is a reminder that presence only shows while it is on. Avatar and banner stay on the PC (they need a file picker).' }
    ]
  },
  {
    version: '1.64.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Mobile : la Gestion par serveur est maintenant complète depuis le téléphone. Sous « Salons, rôles & messages » de chaque serveur : choisir les salons de logs (sanctions, modération, messages, vocal, rôles, boost, anti-raid), le salon des suggestions, les salons d’arrivée/départ et le vocal « créer le mien » ; le rôle muet, les rôles modérateurs, protégés (no-derank) et pingés en raid ; les salons photo-only et exclus des logs ; la liste des mots interdits ; et les messages d’arrivée/départ. Les listes de salons et de rôles ne sont envoyées que pour le serveur ouvert, pour rester léger.', en: 'Mobile: per-server Management is now complete from the phone. Under each server’s "Channels, roles & messages": pick the log channels (sanctions, moderation, messages, voice, roles, boost, anti-raid), the suggestions channel, the welcome/goodbye channels and the join-to-create voice; the mute role, moderator / protected (no-derank) / raid-ping roles; picture-only and log-excluded channels; the bad-word list; and the welcome/goodbye messages. Channel and role lists are sent only for the open server, to stay light.' }
    ]
  },
  {
    version: '1.63.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Mobile : régler les sensibilités de la Gestion par serveur, pas seulement les on/off. Sous « Réglages fins » de chaque serveur : messages et fenêtre de l’anti-spam, mentions max, arrivées et fenêtre de l’anti-raid, limite du /clear, portée de l’anti-lien (invitations ou tous les liens) et préfixe des commandes. Le PC encadre chaque valeur et l’applique aussitôt.', en: 'Mobile: tune the Server Manager sensitivities per server, not just the on/off switches. Under each server’s "Fine settings": anti-spam messages and window, max mentions, anti-raid joins and window, /clear limit, anti-link scope (invites or all links) and the command prefix. The PC clamps each value and applies it right away.' }
    ]
  },
  {
    version: '1.62.0',
    date: '2026-12-20',
    items: [
      { kind: 'fix', fr: 'Collecteur d’ID : les options (auteurs de messages, mentions, arrivées, ignorer les bots) étaient des interrupteurs sans texte à côté. Elles ont maintenant leur libellé et une courte explication.', en: 'ID collector: the options (message authors, mentions, joins, skip bots) were switches with no text beside them. They now have their label and a short explanation.' },
      { kind: 'feat', fr: 'Journal des messages (serveurs) : nouvelle option « Ignorer les bots », activée par défaut. Les bots qui éditent ou suppriment leurs propres messages étaient la principale source de spam dans les logs.', en: 'Server message logger: new "Skip bots" option, on by default. Bots editing or deleting their own messages were the main source of log spam.' }
    ]
  },
  {
    version: '1.61.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Mobile : régler la Gestion (Server Manager) par serveur depuis le téléphone. Dans l’onglet Bots, chaque bot ouvre la liste de ses serveurs, et pour chaque serveur tu actives/coupes les protections principales (Gestion active, anti-spam, anti-lien, anti-mentions, mots interdits, anti-raid et son verrouillage, publication auto, commandes publiques). Le PC applique tout de suite.', en: 'Mobile: tune the Server Manager per server from the phone. In the Bots tab, each bot opens the list of its servers, and for each server you turn the main protections on or off (management on, anti-spam, anti-link, anti-mass-mention, bad words, anti-raid and its lock, auto-publish, public commands). The PC applies it right away.' }
    ]
  },
  {
    version: '1.60.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'App mobile : vrai accueil. Fini la simple liste d’interrupteurs : l’app a maintenant un écran d’accueil avec l’état du PC, des tuiles « Selfbot / Modules / Bots » (combien d’actifs), et la liste de tout ce qui tourne. Une barre d’onglets en bas sépare l’accueil, le hub selfbot et le hub des bots.', en: 'Mobile app: a real home. No more flat list of switches: the app now has a home screen with the PC status, "Selfbot / Modules / Bots" tiles (how many are active), and a list of everything running. A bottom tab bar splits the home, the selfbot hub and the bot hub.' }
    ]
  },
  {
    version: '1.59.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Rich Presence : nouveau menu « Chrono ». En plus de l’horodatage personnalisé, tu peux faire démarrer le compteur depuis la connexion, depuis la dernière mise à jour de la présence, depuis le lancement de l’app, ou afficher ton heure locale (la carte se lit alors comme une horloge). Le chrono marche maintenant même sans application id.', en: 'Rich Presence: new "Timer" menu. On top of a custom timestamp, you can start the counter from the connection, from the last presence update, from the app launch, or show your local time (the card then reads like a clock). The timer now works even without an application id.' }
    ]
  },
  {
    version: '1.58.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'Liaison téléphone sans bot : fini le bot et le salon relais à choisir. Tu génères un code, tu le scannes sur le téléphone, c’est lié. Le PC et le téléphone passent par un petit relais public chiffré de bout en bout (il ne voit que du charabia), ça marche de n’importe où, et tu peux mettre ton propre serveur relais dans les réglages avancés.', en: 'Bot-free phone link: no more picking a bot and a relay channel. Generate a code, scan it on the phone, and it is linked. The PC and phone go through a small end-to-end-encrypted public relay (it only ever sees ciphertext), it works from anywhere, and you can point at your own relay server in the advanced settings.' },
      { kind: 'fix', fr: 'Après cette mise à jour, il faut ré-appairer une fois le téléphone (l’ancien lien et le nouveau ne sont pas compatibles).', en: 'After this update, pair the phone once more (the old link and the new one are not compatible).' }
    ]
  },
  {
    version: '1.57.0',
    date: '2026-12-20',
    items: [
      { kind: 'feat', fr: 'App mobile : contrôle complet comme sur le PC. Le téléphone pilote désormais aussi tes comptes selfbot (chaque module, module entier ou compte par compte) et peut allumer/éteindre chaque bot du coffre, pas seulement voir leur état. C’est toujours le PC qui héberge : un bot allumé depuis le téléphone reste connecté même quand le téléphone est absent.', en: 'Mobile app: full control like on the PC. The phone now also drives your selfbot accounts (each module, whole module or per account) and can switch each vault bot on or off, not just watch its state. The PC still hosts: a bot turned on from the phone stays connected even while the phone is away.' }
    ]
  },
  {
    version: '1.56.0',
    date: '2026-12-17',
    items: [
      { kind: 'feat', fr: 'Bot Hub : la personnalisation du bot (nom, avatar, statut en ligne/absent/ne pas déranger, activité) est maintenant directement sur chaque bot du hub, via le bouton « Personnaliser ». Un interrupteur « garder les bots en ligne » y est aussi, car le statut ne s’affiche que si le bot est maintenu connecté.', en: 'Bot Hub: bot customization (name, avatar, online/idle/dnd status, activity) is now right on each bot in the hub, via the "Customize" button. A "keep bots online" switch sits there too, since the status only shows while the bot is kept connected.' },
      { kind: 'fix', fr: 'App mobile : la mise à jour automatique est réparée. L’APK de chaque version porte désormais le bon numéro de version, donc le téléphone détecte et propose les nouvelles versions tout seul.', en: 'Mobile app: auto-update is fixed. Each release APK now carries the correct version number, so the phone detects and offers new versions on its own.' }
    ]
  },
  {
    version: '1.55.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : backups de serveur. `server backup <nom>` enregistre les rôles et salons, `backup list server` les liste, et `load server backup <nom>` recrée ce qui manque (rôles/salons supprimés, p. ex. après un raid) sans jamais rien effacer. `delete server backup <nom>` pour nettoyer.', en: 'Server Manager: server backups. `server backup <name>` snapshots roles and channels, `backup list server` lists them, and `load server backup <name>` recreates what is missing (deleted roles/channels, e.g. after a raid) without ever deleting anything. `delete server backup <name>` to clean up.' }
    ]
  },
  {
    version: '1.54.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : modmail. `modmail on` ouvre un salon privé (visible par les rôles mod) dès qu’un membre écrit au bot en DM ; le staff répond en écrivant dans le salon, `openmodmail <membre>` ouvre une conversation à l’avance, `close` termine.', en: 'Server Manager: modmail. `modmail on` opens a private channel (visible to mod roles) whenever a member DMs the bot; staff reply by typing in the channel, `openmodmail <member>` starts one proactively, `close` ends it.' }
    ]
  },
  {
    version: '1.53.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : `custom transfer <id>` copie les commandes custom d’un autre serveur du bot, `add/del button <lien>` ajoute/retire un bouton-lien sur un message du bot (en réponse), et `newsticker [nom]` crée un sticker à partir d’un sticker/image en réponse.', en: 'Server Manager: `custom transfer <id>` copies custom commands from another of the bot’s servers, `add/del button <link>` adds/removes a link button on a bot message (as a reply), and `newsticker [name]` creates a sticker from a replied sticker/image.' }
    ]
  },
  {
    version: '1.52.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : formulaires. `formulaire create <#salon-log> | Titre | Q1 | Q2 …` crée un formulaire (jusqu’à 5 questions), `formulaire panel <id>` poste un bouton « Répondre » qui ouvre une fenêtre de saisie, et les réponses arrivent dans le salon de log.', en: 'Server Manager: forms. `formulaire create <#log-channel> | Title | Q1 | Q2 …` creates a form (up to 5 questions), `formulaire panel <id>` posts an "Answer" button that opens a modal, and the replies land in the log channel.' }
    ]
  },
  {
    version: '1.51.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : système de tickets. `ticket panel [salon]` poste un bouton d’ouverture, `ticket category/role/log` configurent la catégorie, les rôles support et les logs ; dans un ticket, `claim`, `rename <nom>`, `add/del <membre>` et `close [raison]`.', en: 'Server Manager: ticket system. `ticket panel [channel]` posts an open button, `ticket category/role/log` set the category, support roles and logs; inside a ticket, `claim`, `rename <name>`, `add/del <member>` and `close [reason]`.' },
      { kind: 'fix', fr: 'Gestion : la commande `help` n’est plus coupée (envoyée en plusieurs messages).', en: 'Server Manager: the `help` command is no longer cut off (sent across several messages).' }
    ]
  },
  {
    version: '1.50.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : arrivées et départs. `join settings` / `leave settings` configurent le message de bienvenue/adieu, le salon, l’autorole (`join role add/del`) et le DM de bienvenue, avec les variables `{user}` `{username}` `{server}` `{count}`. `join test` / `leave test` pour prévisualiser.', en: 'Server Manager: joins and leaves. `join settings` / `leave settings` configure the welcome/goodbye message, channel, autorole (`join role add/del`) and welcome DM, with `{user}` `{username}` `{server}` `{count}` variables. `join test` / `leave test` to preview.' }
    ]
  },
  {
    version: '1.49.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : réglages par salon. `spam/link allow/deny/reset [salon]` force l’antispam/antilink salon par salon, `public allow/deny/reset [salon]` fait de même pour les commandes publiques, `autopublish on/off` republie automatiquement les annonces, et `autodelete moderation command <on/off/durée>` efface les commandes après coup.', en: 'Server Manager: per-channel settings. `spam/link allow/deny/reset [channel]` forces antispam/antilink per channel, `public allow/deny/reset [channel]` does the same for public commands, `autopublish on/off` auto-crossposts announcements, and `autodelete moderation command <on/off/delay>` clears command messages afterwards.' }
    ]
  },
  {
    version: '1.48.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : `create <émoji> [nom]` copie un émoji (nitro ou d’un autre serveur) sur ton serveur.', en: 'Server Manager: `create <emoji> [name]` copies an emoji (nitro or from another server) onto your server.' }
    ]
  },
  {
    version: '1.47.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : `restrict <émoji> <rôle>` réserve un émoji du serveur à certains rôles (`unrestrict` annule), et `autoreact add/del <salon> <émoji>` fait réagir le bot automatiquement à chaque message d’un salon (`autoreact list` pour voir).', en: 'Server Manager: `restrict <emoji> <role>` locks a server emoji to roles (`unrestrict` undoes it), and `autoreact add/del <channel> <emoji>` makes the bot auto-react to every message in a channel (`autoreact list` to view).' }
    ]
  },
  {
    version: '1.46.0',
    date: '2026-12-16',
    items: [
      { kind: 'feat', fr: 'Gestion : commandes vocales. `voicemove <départ> <arrivée>` déplace tout le monde d’un salon vocal à un autre, `voicekick <membre>` déconnecte, `cleanup [salon]` vide un salon vocal, `bringall <salon>` rassemble tous les membres en vocal.', en: 'Server Manager: voice commands. `voicemove <from> <to>` moves everyone between voice channels, `voicekick <member>` disconnects, `cleanup [channel]` empties a voice channel, `bringall <channel>` gathers everyone in voice.' }
    ]
  },
  {
    version: '1.45.0',
    date: '2026-12-15',
    items: [
      { kind: 'feat', fr: 'Gestion : giveaways. `giveaway <durée> [nb] <lot>` lance un tirage (réaction 🎉), `end giveaway <id>` le termine tout de suite, `reroll [id]` retire au sort. Les giveaways survivent au redémarrage.', en: 'Server Manager: giveaways. `giveaway <duration> [count] <prize>` starts a 🎉 draw, `end giveaway <id>` ends it now, `reroll [id]` draws again. Giveaways survive a restart.' }
    ]
  },
  {
    version: '1.44.0',
    date: '2026-12-15',
    items: [
      { kind: 'feat', fr: 'Lien téléphone : le téléphone voit et pilote maintenant TOUS les modules selfbot, compte par compte (allumer/éteindre à distance), en plus des scripts du hub bots. Un pas de plus vers « tout gérer depuis le tel ».', en: 'Phone Link: the phone now sees and controls ALL selfbot modules, account by account (toggle remotely), on top of the bot-hub scripts. One step closer to managing everything from the phone.' }
    ]
  },
  {
    version: '1.43.0',
    date: '2026-12-15',
    items: [
      { kind: 'feat', fr: 'Gestion (Server Manager) : nouvelles commandes de bot sur tes serveurs. `calc` (calculs), `choose` (tirage au sort), `wiki` et `wiki search` (Wikipédia), `loading` (barre de chargement), `sync` (synchronise les permissions d’un salon avec sa catégorie) et `renew` (recrée un salon à neuf).', en: 'Server Manager: new bot commands for your servers. `calc` (math), `choose` (random pick), `wiki` and `wiki search` (Wikipedia), `loading` (progress bar), `sync` (sync a channel’s permissions with its category) and `renew` (recreate a channel fresh).' }
    ]
  },
  {
    version: '1.42.2',
    date: '2026-12-15',
    items: [
      { kind: 'fix', fr: 'Bots : fin des reconnexions en boucle (environ toutes les 50 s) quand un même bot est partagé par plusieurs usages, par exemple le relais du Lien téléphone et la Modération. La connexion reste stable.', en: 'Bots: fixed the reconnect loop (about every 50s) when one bot is shared by several uses, e.g. the Phone Link relay and Moderation. The connection now stays stable.' }
    ]
  },
  {
    version: '1.42.1',
    date: '2026-12-15',
    items: [
      { kind: 'fix', fr: 'Farm de quêtes : un avertissement rappelle que les quêtes sont réservées aux comptes majeurs. Sur un compte adolescent ou enfant elles sont bloquées, et tenter de les farmer expose à une sanction rapide.', en: 'Quest Farm: a warning now reminds you that quests are for adult accounts only. On a teen or child account they are blocked, and trying to farm them risks a quick sanction.' }
    ]
  },
  {
    version: '1.42.0',
    date: '2026-12-15',
    items: [
      { kind: 'feat', fr: 'Lien téléphone : le code d’appairage s’affiche maintenant en QR, à scanner directement depuis l’app mobile (le copier-coller reste possible).', en: 'Phone Link: the pairing code now shows as a QR to scan straight from the mobile app (copy-paste still works).' }
    ]
  },
  {
    version: '1.41.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Nouveau module « Lien téléphone » (base, côté PC). Il prépare le pilotage de Darling depuis un futur APK Android : un bot relais crée un salon privé, tout passe chiffré de bout en bout, et le token du bot ne quitte jamais le PC. L’app mobile arrive ensuite.', en: 'New "Phone Link" module (foundation, PC side). It sets up driving Darling from a future Android APK: a relay bot opens a private channel, everything is end-to-end encrypted, and the bot token never leaves the PC. The mobile app comes next.' }
    ]
  },
  {
    version: '1.40.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Darling peut tourner en arrière-plan. Dans Réglages, trois nouvelles options, toutes désactivées par défaut : fermer la fenêtre dans la zone de notification au lieu de quitter (icône près de l’horloge, clic droit pour quitter), lancer Darling au démarrage de Windows (fenêtre cachée), et empêcher le PC de se mettre en veille tout seul tant que Darling tourne.', en: 'Darling can run in the background. Settings has three new options, all off by default: close the window to the system tray instead of quitting (icon near the clock, right-click to quit), start Darling with Windows (window hidden), and stop the PC from going to sleep on its own while Darling is running.' },
      { kind: 'fix', fr: 'L’ancienne option « Réduire dans la zone de notification » ne faisait rien. Elle est remplacée par celle qui marche, à activer toi-même.', en: 'The old "Minimize to tray" option did nothing. It is replaced by one that works, which you turn on yourself.' }
    ]
  },
  {
    version: '1.39.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Gestion : activation bot par bot. Chaque bot a maintenant son propre interrupteur Gestion (au lieu d\'un seul global), réglable depuis le Bot Hub (toggle sur chaque carte) comme depuis la page Gestion (pastilles). Depuis le Bot Hub, un bouton « Gestion » sur chaque bot ouvre directement sa page de réglages, déjà calée sur ce bot.', en: 'Server Manager: per-bot enable. Each bot now has its own Server Manager switch (instead of one global one), toggled from the Bot Hub (a toggle on each bot card) or the Server Manager page (the bot pills). From the Bot Hub, a "Server Manager" button on each bot opens its settings page already focused on that bot.' }
    ]
  },
  {
    version: '1.38.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Gestion (bot) vague 5 : Communauté & outils : le portage de Gestion V2 est complet. Utilitaires (serverinfo, user/member, role, channel, pic/banner, server pic/banner, snipe, emoji, boosters, alladmins, allbots, botadmins, rolemembers). Modération+ (cmute/tempcmute/uncmute, mutelist, unmuteall, noderank, massiverole/unmassiverole, piconly, public, perms + set/del perm, clear perms). Bot control (set name/pic/profil, theme, activité stream/playto/watch/listen/compet, remove activity, online/idle/dnd/invisible, server list, invite/leave, mp, mainprefix, blacklist bl/unbl/blinfo/bl list/clear bl). Communauté : menus de rôles à boutons (rolemenu), suggestions avec votes + leaderboard, rappels programmés (reminder), vocaux temporaires (tempvoc), commandes custom, backups d’émojis (create/list/load/delete). Tout reste par serveur et s’active d’un coup via le toggle Gestion.', en: 'Server Manager (bot) wave 5, Community & tools: the Gestion V2 port is complete. Utilities (serverinfo, user/member, role, channel, pic/banner, server pic/banner, snipe, emoji, boosters, alladmins, allbots, botadmins, rolemembers). Moderation+ (cmute/tempcmute/uncmute, mutelist, unmuteall, noderank, massiverole/unmassiverole, piconly, public, perms + set/del perm, clear perms). Bot control (set name/pic/profil, theme, stream/playto/watch/listen/compet activity, remove activity, online/idle/dnd/invisible, server list, invite/leave, mp, mainprefix, blacklist bl/unbl/blinfo/bl list/clear bl). Community: button role menus (rolemenu), suggestions with votes + leaderboard, scheduled reminders, temporary voice channels (tempvoc), custom commands, emoji backups (create/list/load/delete). Everything stays per-server and turns on at once with the Gestion toggle.' }
    ]
  },
  {
    version: '1.37.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Gestion (bot) vague 4 : Logs, par serveur. Le bot peut journaliser dans les salons de ton choix : modération (via le journal d\'audit), messages supprimés et édités (avec le contenu d\'avant), activité vocale (arrivées/départs/déplacements), changements de rôles, boosts gagnés/perdus. Exclusion de salons avec « nolog », création automatique de tous les salons de logs avec « autoconfiglog », et embed de remerciement personnalisable au boost ({user}/{guild}). Commandes : modlog/messagelog/voicelog/rolelog/boostlog on/off [salon], nolog add/del, autoconfiglog, boost embed on/off/test, set boostembed. Réglable aussi depuis la page.', en: 'Server Manager (bot) wave 4, Logs, per server. The bot can log to channels of your choice: moderation (from the audit log), deleted and edited messages (with the previous content), voice activity (joins/leaves/moves), role changes, boosts gained/lost. Exclude channels with "nolog", auto-create every log channel with "autoconfiglog", and a customisable boost thank-you embed ({user}/{guild}). Commands: modlog/messagelog/voicelog/rolelog/boostlog on/off [channel], nolog add/del, autoconfiglog, boost embed on/off/test, set boostembed. Also configurable from the page.' }
    ]
  },
  {
    version: '1.36.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Gestion (bot) vague 3 : Antiraid, par serveur. Le bot surveille le journal d\'audit de chaque serveur et voit qui fait quoi. Protections anti-abus staff, chacune off/on/max (max ignore la whitelist) : antiupdate, antichannel, antirole (danger/all), antiwebhook, antiunban, antibot, antiban, antieveryone, antidéconnexion, avec annulation de l\'action quand c\'est possible et punition graduée (derank/kick/ban). Antitoken (expulse les vagues de connexions) et mode « lock », âge de compte minimum, whitelist, blacklist rank, salon de logs antiraid et ping de rôles. Commandes : secur, antitoken, creation limit, antiupdate/antichannel/antirole/antiwebhook/antiunban/antibot/antiban/antieveryone/antideco, blrank, punition, wl/unwl/clear wl, clear webhooks, raidlog, raidping. Réglable aussi depuis la page, serveur par serveur.', en: 'Server Manager (bot) wave 3, Antiraid, per server. The bot watches each server\'s audit log and sees who does what. Staff-abuse protections, each off/on/max (max ignores the whitelist): antiupdate, antichannel, antirole (danger/all), antiwebhook, antiunban, antibot, antiban, antieveryone, antidisconnect, reverting the action when possible plus an escalating punishment (derank/kick/ban). Antitoken (kicks join waves) with a "lock" mode, minimum account age, whitelist, blacklist rank, an antiraid log channel and role pings. Commands: secur, antitoken, creation limit, antiupdate/antichannel/antirole/antiwebhook/antiunban/antibot/antiban/antieveryone/antideco, blrank, punition, wl/unwl/clear wl, clear webhooks, raidlog, raidping. Also configurable from the page, server by server.' }
    ]
  },
  {
    version: '1.35.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Gestion (bot) vague 2 : Automodération + réglages, par serveur. Protections : antispam, antilink (invite/all), antimassmention, mots interdits, avec moteur strikes → punition graduée (mute/kick/ban). Nouvelles commandes de réglage en jeu : settings, prefix, say, timeout, clear limit, set muterole, muterole, antispam/antilink/antimassmention/antibadword, badword add/del/list, clear badwords, strike, punish, add/del punish, punish setup. Extras : banlist, unbanall, lockall/unlockall, slowmode, temprole/untemprole, clear all sanctions. Les protections s\'activent et se règlent aussi depuis la page, serveur par serveur.', en: 'Server Manager (bot) wave 2, Automod + settings, per server. Protections: anti-spam, anti-link (invite/all), anti-mass-mention, banned words, with a strikes → escalating punishment engine (mute/kick/ban). New in-chat setting commands: settings, prefix, say, timeout, clear limit, set muterole, muterole, antispam/antilink/antimassmention/antibadword, badword add/del/list, clear badwords, strike, punish, add/del punish, punish setup. Extras: banlist, unbanall, lockall/unlockall, slowmode, temprole/untemprole, clear all sanctions. Protections can also be toggled and tuned from the page, server by server.' }
    ]
  },
  {
    version: '1.34.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Nouveau module bot « Gestion » (hub Bots) : un vrai bot de modération multi-serveurs, avec des réglages indépendants par serveur. Commandes : clear, warn, mute/tempmute/unmute (timeout ou rôle muet), kick, ban/tempban/unban, addrole/delrole, derank, lock/unlock, et casier (sanctions, del/clear sanction). Plusieurs bots peuvent tourner en parallèle, chacun avec son préfixe, ses rôles mod, son salon de logs par serveur. Nécessite les intents MESSAGE CONTENT et SERVER MEMBERS.', en: 'New "Server Manager" bot module (Bots hub): a real multi-server moderation bot with independent per-server settings. Commands: clear, warn, mute/tempmute/unmute (timeout or mute role), kick, ban/tempban/unban, addrole/delrole, derank, lock/unlock, and a sanction history (sanctions, del/clear sanction). Several bots can run in parallel, each with its own prefix, mod roles and log channel per server. Needs the MESSAGE CONTENT and SERVER MEMBERS intents.' }
    ]
  },
  {
    version: '1.33.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Liens de message cliquables ajoutés à Auto Responder (saute au message qui a déclenché la réponse) et Fake Pings (ouvre le salon marqué). Un clic ouvre le message dans Discord.', en: 'Clickable message links added to Auto Responder (jump to the message that triggered the reply) and Fake Pings (open the channel you marked). One click opens the message in Discord.' }
    ]
  },
  {
    version: '1.32.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes : Badges garde chaque compte connecté à part (cookie, empreinte, totaux et journaux par compte). Plusieurs comptes peuvent farmer heures de jeu, variété, stream et Live Idle en même temps ; un sélecteur de comptes permet de passer de l\'un à l\'autre sans couper les autres.', en: 'Multi-account: Badges keeps each connected account separate (cookie, fingerprint, totals and logs per account). Several accounts can farm game time, variety, stream and Live Idle at once; an account switcher lets you move between them without stopping the others.' }
    ]
  },
  {
    version: '1.31.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (divers) : Random Nickname, Guild Tag Changer, Ticket Replier, Command Runner et Command Library gardent chacun leur compte connecté à part. Plusieurs comptes peuvent tourner en même temps, chacun avec ses réglages, ses compteurs et ses journaux. Changer le compte affiché ne coupe plus les autres.', en: 'Multi-account (misc): Random Nickname, Guild Tag Changer, Ticket Replier, Command Runner and Command Library each keep their own account connected. Several accounts can run at once, each with its own settings, counters and logs. Switching the shown account no longer disconnects the others.' }
    ]
  },
  {
    version: '1.30.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (outils) : Server Clone, Dump, Account Cleaner, Transfer Bans, Emoji Copier, Message Wiper, DM Purge et Privacy Sweep gardent chacun leur compte connecté à part. Plusieurs comptes peuvent lancer leurs opérations en même temps, chacun avec sa progression, ses résultats et ses journaux.', en: 'Multi-account (tools): Server Clone, Dump, Account Cleaner, Transfer Bans, Emoji Copier, Message Wiper, DM Purge and Privacy Sweep each keep their own account connected. Several accounts can run their operations at once, each with its own progress, results and logs.' }
    ]
  },
  {
    version: '1.29.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (outils) : Recherche d’utilisateur, Get Profile, Bot Checker, Check VC, ID Collector, Steam Key Redeemer et Server Analytics gardent chacun leur compte connecté à part. Tu peux brancher plusieurs comptes à la fois, changer celui affiché sans couper les autres, et chaque compte garde ses résultats, ses compteurs et ses journaux.', en: 'Multi-account (tools): User Search, Get Profile, Bot Checker, Check VC, ID Collector, Steam Key Redeemer and Server Analytics each keep their own account connected. You can hook up several accounts at once, switch the shown one without cutting the others, and each keeps its own results, counters and logs.' }
    ]
  },
  {
    version: '1.28.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (suite) : Présence (Rich Presence), Statut programmé, Voice Manager, UwU Farm et Auto-Bump tournent maintenant sur plusieurs comptes en même temps, chacun avec ses réglages, ses compteurs, son activité vocale et ses tâches, et reprennent tout seuls au démarrage.', en: 'Multi-account (continued): Rich Presence, Timed Status, Voice Manager, UwU Farm and Auto-Bump now run on several accounts at once, each with its own settings, counters, voice activity and tasks, and auto-resume on startup.' }
    ]
  },
  {
    version: '1.27.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (suite) : Accueil & anti-raid, Scam Detector, Honeypot, Auto Message Sender, Typing Simulator, Fake Pings et Session Guard tournent maintenant sur plusieurs comptes en même temps, chacun avec ses réglages, ses incidents, ses tâches et ses journaux, et reprennent tout seuls au démarrage.', en: 'Multi-account (continued): Welcome & anti-raid, Scam Detector, Honeypot, Auto Message Sender, Typing Simulator, Fake Pings and Session Guard now run on several accounts at once, each with its own settings, incidents, tasks and logs, and auto-resume on startup.' }
    ]
  },
  {
    version: '1.26.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (suite) : AFK, Auto React, Auto Responder, Auto-accept amis et Auto DM Closer tournent maintenant sur plusieurs comptes en même temps, chacun avec ses réglages, son activité et ses compteurs, et reprennent tout seuls au démarrage.', en: 'Multi-account (continued): AFK, Auto React, Auto Responder, Auto Friend Accept and Auto DM Closer now run on several accounts at once, each with its own settings, activity and counters, and auto-resume on startup.' }
    ]
  },
  {
    version: '1.25.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (suite) : les suivis Activité de serveur, Activité d’utilisateur, Statuts et Photos de profil tournent maintenant sur plusieurs comptes en même temps. Chaque compte garde son propre flux, ses réglages, ses cibles et ses compteurs, et reprend tout seul au démarrage.', en: 'Multi-account (continued): the Server Activity, User Activity, Status and Profile trackers now run on several accounts at the same time. Each account keeps its own feed, settings, targets and counters, and auto-resumes on startup.' }
    ]
  },
  {
    version: '1.24.0',
    date: '2026-12-14',
    items: [
      { kind: 'feat', fr: 'Multi-comptes (suite) : les journaux Messages de serveur, Réactions, Ghost Pings et MP tournent maintenant sur plusieurs comptes EN MÊME TEMPS. Chaque compte garde son propre webhook, ses réglages, son flux et ses compteurs, et reprend tout seul au démarrage de l’app.', en: 'Multi-account (continued): the Server Message, Reaction, Ghost Ping and DM loggers now run on several accounts AT THE SAME TIME. Each account keeps its own webhook, settings, feed and counters, and auto-resumes when the app starts.' }
    ]
  },
  {
    version: '1.23.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Server Studio, onglet Membres : sélection multiple avec actions groupées (timeout, retrait du timeout, expulsion, ban, ajout ou retrait d’un rôle, envoi espacé), filtre par rôle ou par membres en timeout, badge de fin de timeout et retrait en un clic, choix des messages à supprimer lors d’un ban. Nouvelles vues Bannis (recherche, raison, débannir) et Journal d’audit Discord (filtre par type d’action, détail des modifications, pagination).', en: 'Server Studio, Members tab: multi-select with bulk actions (timeout, remove timeout, kick, ban, add or remove a role, paced requests), filter by role or by timed-out members, timeout end badge and one-click removal, choice of messages to delete when banning. New Bans view (search, reason, unban) and Discord Audit Log view (filter by action type, change details, pagination).' }
    ]
  },
  {
    version: '1.22.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Hub : plusieurs comptes peuvent faire tourner leurs scripts EN MÊME TEMPS. Changer le compte affiché ne coupe plus les scripts des autres comptes ; chacun garde ses réglages et son activité, en parallèle.', en: 'Hub: several accounts can now run their scripts AT THE SAME TIME. Switching the shown account no longer stops the other accounts’ scripts; each keeps its own settings and activity, in parallel.' },
      { kind: 'feat', fr: 'Giveaway Joiner passe en multi-comptes : il entre dans les giveaways sur chaque compte activé, et reprend tout seul les comptes activés au démarrage de l’app. Un badge « +N » dans le hub montre sur combien d’autres comptes un script tourne.', en: 'Giveaway Joiner goes multi-account: it enters giveaways on every enabled account and auto-resumes the enabled accounts when the app starts. A "+N" badge in the hub shows how many other accounts a script runs on.' }
    ]
  },
  {
    version: '1.21.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Server Studio, onglet Audit : contrôle aussi les réglages de sécurité du serveur (niveau de vérification, 2FA exigée pour la modération, filtre de contenu, notifications par défaut), repère les rôles « Gérer les rôles » placés au-dessus d’un rôle admin (escalade possible), les permissions de salon sensibles données à @everyone, à un rôle ou à un membre, les webhooks et exclusions ouverts à tous, et les rôles en double. Résultats classés par zone et par niveau, filtrables, et rapport Markdown à copier ou à enregistrer.', en: 'Server Studio, Audit tab: now also checks server security settings (verification level, 2FA required for moderation, content filter, default notifications), flags Manage Roles roles placed above an admin role (escalation risk), sensitive channel permissions granted to @everyone, a role or a single member, webhooks and timeouts open to everyone, and duplicate roles. Results grouped by area and level, filterable, plus a Markdown report to copy or save.' }
    ]
  },
  {
    version: '1.20.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Server Studio, onglet Emojis : import de plusieurs images d’un coup (noms modifiables, envoi espacé pour éviter les limites), copie d’emojis depuis un autre serveur où tu es, recherche, renommage sur place, copie du code <:nom:id>, compteurs de places statiques et animées selon le niveau de boost, et téléchargement de tous les emojis dans Darling Dumps.', en: 'Server Studio, Emojis tab: import several images at once (editable names, paced uploads to avoid rate limits), copy emojis from another server you are in, search, in-place rename, copy the <:name:id> code, static and animated slot counters based on the boost tier, and download every emoji to Darling Dumps.' }
    ]
  },
  {
    version: '1.19.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Transfert des GIF favoris : copie les GIF favoris d’un compte du coffre vers un autre (aucun token à coller). Fusion sans perte : la cible garde tous ses favoris et ses autres réglages, seuls les GIF manquants sont ajoutés. Aperçu avant transfert, sauvegarde automatique de la cible et restauration en un clic.', en: 'New GIF Favorites Transfer module: copies the favorite GIFs of one vault account onto another (no token to paste). Lossless merge: the target keeps all its favorites and other settings, only the missing GIFs are added. Preview before transferring, automatic backup of the target and one-click restore.' }
    ]
  },
  {
    version: '1.18.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Analyse de serveur : choisis un serveur et obtiens un instantané clair (membres, salons par type, rôles, émojis, stickers, boosts, niveau de boost, niveau de vérification, propriétaire, date de création). Lecture seule, rien n’est modifié sur le serveur.', en: 'New Server Analytics module: pick a server and get a clean snapshot (members, channels by type, roles, emojis, stickers, boosts, boost tier, verification level, owner, creation date). Read-only, nothing is changed on the server.' }
    ]
  },
  {
    version: '1.17.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Valeurs dynamiques : crée des {clés} qui tournent entre plusieurs textes (dans l’ordre ou au hasard, à l’intervalle de ton choix) et écris-les dans n’importe quel champ de la Présence. Clés intégrées aussi : {time}, {date}, {day}, {uptime}. Aperçu en direct de toutes les clés.', en: 'New Dynamic Values module: create {keys} that rotate between several texts (in order or at random, on the interval you choose) and type them in any Presence field. Built-in keys too: {time}, {date}, {day}, {uptime}. Live preview of every key.' },
      { kind: 'feat', fr: 'Nouveau module Paroles : cherche une chanson (base publique LRCLIB, sans compte), lance-la et {custom_lyrics} suit ses paroles ligne par ligne dans ta Présence, avec répétition et décalage réglable. {lyrics_song} affiche « Artiste - Titre ».', en: 'New Lyrics module: search a song (LRCLIB public database, no account), start it and {custom_lyrics} follows its lyrics line by line in your Presence, with repeat and an adjustable offset. {lyrics_song} shows "Artist - Title".' },
      { kind: 'feat', fr: 'Présence : les champs texte acceptent maintenant les {clés} dynamiques, mises à jour toutes seules (au plus toutes les 15 s, limite Discord).', en: 'Presence: text fields now accept dynamic {keys}, updated on their own (at most every 15 s, Discord limit).' }
    ]
  },
  {
    version: '1.16.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Le hub affiche maintenant l’activité du compte pour 12 scripts de plus : Collecteur d’ID, Ping Auto Read, Auto-Bump, Commandes programmées, Auto Message Sender, DM Logger, Ghost Ping Logger, Auto Delete, Ticket Replier, Réactions auto, Répondeur auto et AFK.', en: 'The hub now shows the account’s activity for 12 more scripts: ID Collector, Ping Auto Read, Auto-Bump, Scheduled Commands, Auto Message Sender, DM Logger, Ghost Ping Logger, Auto Delete, Ticket Replier, Auto React, Auto Responder and AFK.' }
    ]
  },
  {
    version: '1.15.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Suite du suivi d’activité par compte : libellés ajoutés pour que d’autres scripts puissent afficher leur compteur dans le hub (collectés, lus, bumps, envoyés, supprimés, réponses, copiés, ghost pings).', en: 'Per-account activity, continued: labels added so more scripts can show their counter in the hub (collected, read, bumps, sent, deleted, replies, copied, ghost pings).' }
    ]
  },
  {
    version: '1.14.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Suivi d’activité par compte dans le hub : chaque script affiche désormais son compteur pour le compte en cours (giveaways rejoints, messages enregistrés, réactions, GIF transférés, arnaques détectées, etc.). Les premiers scripts remontent leur activité ; les autres suivront.', en: 'Per-account activity in the hub: each script now shows its counter for the current account (giveaways joined, messages logged, reactions, GIFs forwarded, scams caught, and more). The first scripts report their activity; others will follow.' }
    ]
  },
  {
    version: '1.13.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Liens de message cliquables dans 6 autres modules : Journal des réactions, Activité du serveur, Suivi d’activité (utilisateur), Server Message Logger, DM Logger et Ghost Ping Logger. Un clic sur « Ouvrir le message » dans le flux ou le journal t’emmène au message dans Discord (pour un message supprimé, à l’endroit où il était dans le salon). Les événements sans message précis (vocal, arrivées, rôles, statuts) n’ont pas de lien.', en: 'Clickable message links in 6 more modules: Reaction Logger, Server Activity Viewer, User Activity Tracker, Server Message Logger, DM Logger and Ghost Ping Logger. Clicking "Open message" in the feed or log takes you to the message in Discord (for a deleted message, to where it was in the channel). Events with no specific message (voice, joins, roles, statuses) have no link.' }
    ]
  },
  {
    version: '1.12.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Auto-Bump passe par compte : chaque compte garde ses propres bumps (salons, commandes, intervalles, plages horaires). Changer de compte arrête proprement les bumps du compte quitté avant de charger ceux du nouveau. Tes bumps actuels sont repris sur le compte déjà choisi.', en: 'Auto-Bump goes per account: each account keeps its own bumps (channels, commands, intervals, time windows). Switching accounts cleanly stops the previous account’s bumps before loading the new one’s. Your current bumps are carried over to the account already selected.' },
      { kind: 'feat', fr: 'Liens de message cliquables dans Participation aux giveaways (journal + nouvelle liste des participations), Collecteur d’ID, Ping Auto Read et Honeypot : un clic ouvre le message concerné dans Discord.', en: 'Clickable message links in Giveaway Joiner (log + a new list of entries), ID Collector, Ping Auto Read and Honeypot: one click opens the message in Discord.' }
    ]
  },
  {
    version: '1.11.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Navigation plus fluide depuis le hub selfbot : quand tu ouvres la page d’un script depuis le hub, un bouton « Retour au hub » apparaît en haut pour y revenir en un clic.', en: 'Smoother navigation from the selfbot hub: when you open a script’s page from the hub, a “Back to hub” button appears at the top to return in one click.' },
      { kind: 'feat', fr: 'La recherche du hub filtre maintenant aussi la liste des comptes (par nom ou identifiant), en plus des scripts. Le compte en cours de gestion reste toujours visible.', en: 'The hub search now also filters the account list (by name or username), on top of the scripts. The account you are currently managing always stays visible.' }
    ]
  },
  {
    version: '1.10.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Début des liens de message cliquables : les scripts qui enregistrent des messages pourront proposer un lien pour ouvrir directement le message concerné dans Discord. Les premiers modules arrivent dans les prochaines mises à jour.', en: 'Start of clickable message links: scripts that log messages will be able to offer a link that opens the message directly in Discord. The first modules land in the next updates.' }
    ]
  },
  {
    version: '1.9.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Refonte du hub par compte, suite : Server Message Logger, Reaction Logger, Honeypot, GIF Forwarder, Server Activity Viewer, Status Tracker, User Activity Tracker, Scam Detector, Profile Tracker, Auto DM Closer, Accueil & anti-raid et Auto-accept amis gardent maintenant leurs réglages propres à chaque compte, avec leurs cibles, salons surveillés, compteurs et historiques séparés. Tes réglages actuels sont repris sur le compte déjà choisi.', en: 'Per-account hub rework, continued: Server Message Logger, Reaction Logger, Honeypot, GIF Forwarder, Server Activity Viewer, Status Tracker, User Activity Tracker, Scam Detector, Profile Tracker, Auto DM Closer, Welcome & anti-raid and Auto Friend Accept now keep their own settings for each account, with their targets, watched channels, counters and history kept separate. Your current settings are carried over to the account already selected.' }
    ]
  },
  {
    version: '1.8.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Refonte du hub par compte, suite : Voice Manager, Présence, Ping Auto Read, DM Purge, Privacy Sweep, Ticket Replier, Session Guard, Auto Delete, Random Nickname, Steam Key Redeemer et UwU Farm gardent maintenant leurs réglages propres à chaque compte, avec leurs compteurs et historiques. Tes réglages actuels sont repris sur le compte déjà choisi.', en: 'Per-account hub rework, continued: Voice Manager, Presence, Ping Auto Read, DM Purge, Privacy Sweep, Ticket Replier, Session Guard, Auto Delete, Random Nickname, Steam Key Redeemer and UwU Farm now keep their own settings for each account, along with their counters and history. Your current settings are carried over to the account already selected.' },
      { kind: 'fix', fr: 'Session Guard : chaque compte a sa propre liste de sessions de confiance (avant, celle d’un compte s’appliquait à l’autre au changement de compte), et un compte sans liste fait d’abord sa base de référence au lieu de déconnecter ses sessions existantes.', en: 'Session Guard: each account has its own trusted-session list (before, one account’s list carried over to the other when switching), and an account with no list first takes its baseline instead of signing out its existing sessions.' },
      { kind: 'feat', fr: 'Steam Key Redeemer : les cookies Steam sont désormais enregistrés par compte.', en: 'Steam Key Redeemer: Steam cookies are now saved per account.' }
    ]
  },
  {
    version: '1.7.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Refonte du hub par compte, suite : Fake Pings, Guild Tag Changer, Simulateur de frappe, Auto Message Sender, Transfert de bans, Get Profile, Global User Search, Bot Checker, Check VC, Emoji Copier et Account Cleaner retiennent maintenant le compte choisi au même format que les autres scripts. Guild Tag Changer et Get Profile gardent leurs réglages par compte, et chaque compte a sa propre liste de messages automatiques. Tes réglages actuels restent sur le compte que tu utilisais.', en: 'Per-account hub rework, continued: Fake Pings, Guild Tag Changer, Typing Simulator, Auto Message Sender, Transfer Bans, Get Profile, Global User Search, Bot Checker, Check VC, Emoji Copier and Account Cleaner now remember the selected account in the same format as the other scripts. Guild Tag Changer and Get Profile keep their settings per account, and each account has its own list of auto messages. Your current settings stay on the account you were using.' }
    ]
  },
  {
    version: '1.6.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Le hub selfbot devient un vrai centre par compte : choisis un compte dans la bande en haut pour gérer les siens, vois l’état de chacun de ses scripts, active/désactive, et clique « Configurer » pour ouvrir directement la page du script. Chaque compte garde ses propres réglages et son activité. La recherche est conservée.', en: 'The selfbot hub becomes a real per-account control center: pick an account from the top strip to manage it, see the status of each of its scripts, toggle them, and click “Configure” to jump straight to a script’s page. Each account keeps its own settings and activity. Search is kept.' }
    ]
  },
  {
    version: '1.5.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Refonte du hub par compte, suite : Collecteur d’ID, Commandes programmées, Bibliothèque de commandes, Export de salon, Effaceur de messages et Clone de serveur gardent maintenant des réglages propres à chaque compte. Les ID collectés, la bibliothèque de commandes et les compteurs d’envoi sont aussi séparés par compte. Tes réglages actuels sont conservés sur le compte que tu utilisais.', en: 'Per-account hub rework, continued: ID Collector, Scheduled Commands, Command Library, Channel Export, Message Wiper and Server Clone now keep their own settings for each account. Collected IDs, the command library and send counters are split per account too. Your current settings are kept on the account you were using.' }
    ]
  },
  {
    version: '1.4.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Refonte du hub par compte, suite : AFK, Réactions auto, Répondeur auto, Ghost Ping Logger et DM Logger gardent maintenant leurs réglages propres à chaque compte (statuts et messages AFK, emojis, règles et stats du répondeur, webhooks des loggers), ainsi que leurs compteurs. Changer de compte recharge ses réglages à lui. Tes réglages actuels sont conservés sur le compte déjà choisi.', en: 'Per-account hub rework, continued: AFK, Auto React, Auto Responder, Ghost Ping Logger and DM Logger now keep their own settings for each account (AFK statuses and messages, emojis, responder rules and stats, logger webhooks), along with their counters. Switching accounts loads that account’s own settings. Your current settings are kept on the account already selected.' }
    ]
  },
  {
    version: '1.3.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Début de la refonte du hub par compte : chaque compte garde désormais ses propres réglages pour un script, au lieu d’une config unique partagée. Premier module converti : Participation aux giveaways (chaque compte a ses mots-clés, délais, filtres et son activité). Les autres modules suivront.', en: 'Start of the per-account hub rework: each account now keeps its own settings for a script instead of one shared config. First module converted: Giveaway Joiner (each account has its own keywords, delays, filters and activity). More modules to follow.' }
    ]
  },
  {
    version: '1.2.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Effaceur de messages : supprime tes propres messages sur la portée de ton choix (un salon, un serveur entier, ou tous tes MP), avec fenêtre de dates, plafond de sécurité, liste blanche de salons à épargner et suppression prudente avec pauses anti-limite. Il ne touche que TES messages. Progression en direct et arrêt à tout moment.', en: 'New Message Wiper module: deletes your own messages across the scope you pick (a channel, a whole server, or all your DMs), with a date window, a safety cap, a whitelist of channels to spare and careful rate-limited deletion. It only ever touches your messages. Live progress and stop-anytime.' }
    ]
  },
  {
    version: '1.1.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Bibliothèque de commandes : garde toutes tes commandes de bots au même endroit, rangées par catégorie, avec favoris, descriptions et recherche. Connecte un compte pour qu’elle collecte toute seule les commandes que tu tapes (selon tes préfixes), avec compteur d’utilisation. Export dans un fichier. Pure référence : elle n’envoie rien.', en: 'New Command Library module: keep all your bot commands in one place, organized by category, with favorites, descriptions and search. Connect an account to have it collect the commands you type on its own (by your prefixes), with a usage counter. Export to a file. Pure reference: it never sends anything.' }
    ]
  },
  {
    version: '1.0.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Commandes programmées : définis une liste de messages ou commandes (ex : !work, owo hunt), chacun avec son salon, son intervalle, un peu d’aléatoire et une simulation de frappe. Quand c’est actif, tout s’envoie tout seul au rythme choisi. Compteurs d’envoi par commande et journal.', en: 'New Scheduled Commands module: define a list of messages or commands (e.g. !work, owo hunt), each with its channel, interval, a bit of jitter and a typing simulation. While active, everything sends on its own at the chosen pace. Per-command sent counters and a log.' }
    ]
  },
  {
    version: '0.99.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Participation aux giveaways : quand c’est actif, repère les messages de giveaway (mots-clés + bouton) et participe en cliquant le bouton (ou en réagissant, en secours) après un délai aléatoire que tu règles. Filtres par mots-clés, liste noire, bots seulement, serveurs et salons. Compteurs et journal des participations.', en: 'New Giveaway Joiner module: while active, spots giveaway messages (keywords + button) and enters by clicking the button (or reacting, as a fallback) after a randomized delay you set. Filters by keywords, blacklist, bots-only, servers and channels. Counters and a join log.' }
    ]
  },
  {
    version: '0.98.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Collecteur d’ID : quand il est actif, enregistre les identifiants uniques qu’il voit passer (auteurs de messages, mentions, arrivées sur un serveur), avec compteurs total / aujourd’hui / dernière heure et détail par source. Filtre par serveur, option ignorer les bots, export .txt et bouton pour ouvrir le dossier. Observation seule : rien n’est envoyé.', en: 'New ID Collector module: while active, records the unique IDs it sees go by (message authors, mentions, server joins), with total / today / last-hour counts and a per-source breakdown. Server filter, skip-bots option, .txt export and an open-folder button. Observation-only: nothing is sent.' }
    ]
  },
  {
    version: '0.97.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Export de salon : archive l’historique d’un salon, d’un MP ou d’un groupe que tu peux déjà lire vers des fichiers .txt (et .html en option) dans « Darling Dumps » sur ton PC. Limite réglable (ou tout), liste des pièces jointes, bouton pour ouvrir le dossier, journal en direct. Lit seulement et écrit sur le disque, rien n’est envoyé.', en: 'New Channel Export module: archives the history of a channel, DM or group you can already read to .txt (and optional .html) files in “Darling Dumps” on your PC. Tunable limit (or all), attachment list, open-folder button, live log. Reads only and writes to disk, nothing is sent.' }
    ]
  },
  {
    version: '0.96.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Clone de serveur : copie la structure d’un serveur (rôles, catégories, salons, permissions, nom et icône) vers un serveur dont tu es propriétaire. Pratique pour dupliquer ou sauvegarder la mise en place d’un serveur. Sélecteurs source/cible, options pour copier ou non les permissions et l’identité, journal détaillé et arrêt à tout moment. Aucun message n’est copié ; le serveur cible est vidé puis reconstruit.', en: 'New Server Clone module: copies a server’s structure (roles, categories, channels, permissions, name and icon) to a server you own. Handy for duplicating or backing up a server layout. Source/target pickers, toggles for copying permissions and identity, a detailed log and stop-anytime. No messages are copied; the target server is wiped then rebuilt.' }
    ]
  },
  {
    version: '0.95.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Farm UwU : lance les commandes OwO (hunt, battle, daily, sell) à intervalles aléatoires et réglables dans un salon choisi. Détection de captcha intégrée : le farm se met en pause et te prévient, puis reprend tout seul une fois le captcha résolu (reprise manuelle possible). Compteurs en direct.', en: 'New UwU Farm module: runs OwO commands (hunt, battle, daily, sell) on randomized, tunable timers in a chosen channel. Built-in captcha detection: the farm pauses and alerts you, then auto-resumes once the captcha is solved (manual resume too). Live counters.' }
    ]
  },
  {
    version: '0.94.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Redeem clés Steam : surveille les salons/serveurs choisis (ou les MP) et active automatiquement les clés Steam trouvées sur ton compte. Tes cookies Steam sont chiffrés par le système (jamais en clair, jamais envoyés ailleurs). Protection anti-blocage intégrée : délai entre essais, pause après trop d’échecs par heure, limite d’échecs par message.', en: 'New Steam Key Redeemer module: watches chosen channels/servers (or DMs) and auto-redeems any Steam keys it finds on your account. Your Steam cookies are OS-encrypted (never stored in clear text, never sent anywhere). Built-in rate-limit protection: delay between tries, pause after too many failures per hour, per-message fail limit.' }
    ]
  },
  {
    version: '0.93.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Infos Valorant : cherche agents, armes, skins, sprays, porte-clés, cartes, modes de jeu, packs, cartes de joueur, monnaies et version du jeu, avec images. Données publiques (valorant-api.com), aucun compte Discord requis.', en: 'New Valorant Fetcher module: look up agents, weapons, skins, sprays, buddies, maps, game modes, bundles, player cards, currencies and game version, with images. Public data (valorant-api.com), no Discord account needed.' }
    ]
  },
  {
    version: '0.92.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Garde des sessions : surveille les connexions actives de ton compte et repère les sessions inconnues. Mode alerte seule (dry-run) ou déconnexion auto, liste de confiance par appareil, auto-confiance des sessions existantes au premier lancement, historique. Si Discord demande la 2FA pour déconnecter, tu entres un code à usage unique (aucun secret 2FA stocké, par sécurité).', en: 'New Session Guard module: watches your account’s active logins and spots unrecognized sessions. Alert-only (dry-run) or auto-logout, a per-device trusted list, auto-trust of existing sessions on first run, and history. If Discord asks for 2FA to log a session out, you enter a one-shot code (no 2FA secret is stored, on purpose).' }
    ]
  },
  {
    version: '0.91.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Réponse aux tickets : quand un salon de ticket s’ouvre sur un serveur que tu surveilles, il poste un message tout fait après un temps de frappe. Filtre par nom de salon ou par catégorie, choix des serveurs depuis la liste du compte. (Version compte, le vrai bot de tickets reste dans le hub Bots.)', en: 'New Ticket Replier module: when a ticket channel opens on a server you watch, it posts a canned message after a typing delay. Filter by channel name or category, pick servers from the account list. (Account version; the real ticket bot stays in the Bots hub.)' }
    ]
  },
  {
    version: '0.90.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Nettoyage MP : supprime tes propres messages dans un salon ou un MP, jusqu’à un nombre choisi, avec progression en direct (max 500 par passage).', en: 'New DM Purge module: deletes your own messages in a channel or DM, up to a chosen amount, with live progress (max 500 per run).' },
      { kind: 'feat', fr: 'Nouveau module Balayage vie privée : scanne tes propres messages (MP, serveurs ou tout) pour repérer les infos sensibles (e-mail, téléphone, adresse, token, clé API, infos de paiement...), affiche un aperçu masqué, et te laisse supprimer en un clic.', en: 'New Privacy Sweep module: scans your own messages (DMs, servers or all) for sensitive info (email, phone, address, token, API key, payment wording...), shows a redacted preview, and lets you delete them in one click.' }
    ]
  },
  {
    version: '0.89.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Réponse auto : réponds tout seul aux messages selon des règles. Correspondance par mot-clé, exact, commence/finit par, regex, tous les mots ou au moins un ; rotation de réponses avec variables ({user}, {choose:a|b}, {random:1-10}...), cooldowns global / par règle / par personne, simulation de frappe, filtres de portée (serveur, salon, MP) et réactions emoji.', en: 'New Auto Responder module: auto-reply to messages by rule. Keyword, exact, starts/ends with, regex, all-of or any-of matching; response rotation with variables ({user}, {choose:a|b}, {random:1-10}...), global / per-rule / per-user cooldowns, typing simulation, scope filters (server, channel, DMs) and emoji reactions.' }
    ]
  },
  {
    version: '0.88.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Lecture auto des pings : garde ton compte connecté et marque un salon comme lu dès que tu y es pingé, pour garder ton badge non-lus propre. Portée configurable (tous les serveurs, une liste de serveurs ou de salons) et option @everyone / @here.', en: 'New Ping Auto Read module: keeps your account connected and marks a channel as read the moment you get pinged there, keeping your unread badge clean. Configurable scope (all servers, a list of servers or channels) and an @everyone / @here option.' }
    ]
  },
  {
    version: '0.87.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Farm de badges amélioré : nouveau mode Live Idle (temps réel) pour le temps de jeu. Il diffuse une présence « joue à … » en direct sur la gateway et envoie de vrais heartbeats toutes les 5 min, donc le temps compte au rythme réel, la seule méthode que Discord crédite encore (les bursts backdatés ont été patchés). Jusqu’à 5 jeux, rotation toutes les 12 h (remplit aussi la variété), 0 % CPU.', en: 'Improved badge farming: new real-time Live Idle mode for Game Time. It broadcasts a live "Playing …" presence over the gateway and sends genuine heartbeats every 5 min, so time counts at real speed, the only method Discord still credits (backdated bursts were patched). Up to 5 games, rotating every 12h (also grows Variety), 0% CPU.' }
    ]
  },
  {
    version: '0.86.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Nouveau module Pseudo aléatoire : te colle un pseudo rigolo et à thème (tech, bouffe, gaming...) sur un serveur ou tous, à la demande ou en rotation automatique.', en: 'New Random Nickname module: sets a funny themed nickname (tech, food, gaming...) on one server or all, on demand or on auto-rotation.' },
      { kind: 'feat', fr: 'Nouveau module Auto-suppression : supprime tes propres messages après un délai (global, avec exceptions par salon, option garder les pièces jointes).', en: 'New Auto Delete module: deletes your own messages after a delay (global, with per-channel overrides and a keep-attachments option).' }
    ]
  },
  {
    version: '0.85.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Twitch rejoint le Bot hub : interrupteur global (le "garder en ligne") dans le hub, et les bots sont pris dans le coffre partagé, communs à Greeter et Tickets. Le hub partagé sait maintenant afficher la présence/activité d\'un bot (statut, "regarde ...", etc.), donc plusieurs scripts sur le même bot partagent une seule connexion au lieu d\'une chacun. Le Bot hub est désormais complet.', en: 'Twitch now lives in the Bot hub: a global switch (its "keep online") there, and bots come from the shared vault, shared with Greeter and Tickets. The shared hub can now show a bot\'s presence/activity (status, "watching ...", etc.), so several scripts on the same bot share a single connection instead of one each. The Bot hub is now complete.' }
    ]
  },
  {
    version: '0.84.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Tickets rejoint le Bot hub : interrupteur global on/off dans le hub, et les bots sont pris dans le coffre partagé (ajoute un bot une fois, Greeter et Tickets le partagent). Plusieurs scripts sur le même bot partagent désormais une seule connexion gateway au lieu d\'une chacun.', en: 'Tickets now lives in the Bot hub: a global on/off switch there, and bots come from the shared vault (add a bot once, Greeter and Tickets share it). Several scripts on the same bot now share a single gateway connection instead of one each.' }
    ]
  },
  {
    version: '0.83.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Le fond change vraiment selon le thème, pas que les couleurs : Obsidian a un tissage carbone mat, Midnight un ciel étoilé, Cyber une grille néon serrée, Crimson des hachures noir, Yandere des colonnes de cathédrale. Chaque thème est un décor différent.', en: 'The background itself now changes with the theme, not just the colors: Obsidian has a matte carbon weave, Midnight a starfield, Cyber a tight neon grid, Crimson noir hatching, Yandere cathedral columns. Each theme is a different set.' },
      { kind: 'feat', fr: 'Sidebar revue : un champ de filtre en haut de la liste pour retrouver un module en tapant son nom, et des en-têtes de groupe plus propres (filet + compteur).', en: 'Sidebar reworked: a filter field above the list to find a module by typing its name, and cleaner group headers (hairline + count).' }
    ]
  },
  {
    version: '0.82.0',
    date: '2026-12-13',
    items: [
      { kind: 'feat', fr: 'Chaque thème est maintenant un vrai design à part, pas juste des couleurs : forme des coins, police de titre, style des cartes et ambiance propres. Obsidian = studio graphite mat et carré ; Midnight = nuit papier toute douce et arrondie (titres manuscrits) ; Cyber = HUD néon anguleux (titres Orbitron, scanlines) ; Crimson = film noir slab ; Yandere = gothique. Change de thème dans les Réglages pour voir.', en: 'Each theme is now a design of its own, not just colors: corner shape, heading font, card style and ambience are all distinct. Obsidian = flat matte graphite studio; Midnight = soft rounded "paper at night" (handwritten headings); Cyber = angular neon HUD (Orbitron headings, scanlines); Crimson = film-noir slab; Yandere = gothic. Switch theme in Settings to see.' }
    ]
  },
  {
    version: '0.81.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Crimson devient un vrai thème à part entière : ambiance film noir (vignette profonde, lent balayage de lumière rouge, cartes aux filets crimson), sobre et cinématographique. Les autres thèmes recevront aussi leur identité propre ensuite.', en: 'Crimson becomes a true theme of its own: film-noir ambience (deep vignette, slow red light sweep, crimson-edged cards), sober and cinematic. The other themes will get their own identity next too.' }
    ]
  },
  {
    version: '0.80.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Refonte visuelle (passe 1) : look plus épuré et premium. Cartes aux filets neutres (l’accent est gardé pour les moments forts : bouton principal, nav active), en-têtes de page mieux hiérarchisés avec une ligne de séparation, glow adouci, et séparateurs dans la barre latérale pour un rangement plus clair.', en: 'Visual overhaul (pass 1): cleaner, more premium look. Cards use neutral hairlines (the accent is kept for the moments that matter: primary button, active nav), page headers with clearer hierarchy and a divider, softer glow, and separators in the sidebar for tidier grouping.' }
    ]
  },
  {
    version: '0.79.3',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Thème yandere : plus de double barre de défilement qui descendait dans le vide. Les effets (fissures, sang, yeux...) sont désormais verrouillés sur l’écran et ne débordent plus la page.', en: 'Yandere theme: no more second scrollbar running off into empty space. The effects (cracks, blood, eyes...) are now locked to the viewport and can no longer stretch the page.' }
    ]
  },
  {
    version: '0.79.2',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Aperçu Rich Presence : les images hébergées ailleurs que sur Discord (imgur, pinimg...) s’affichent de nouveau dans l’aperçu intégré. Sur ton vrai profil Discord elles passaient déjà par le proxy, c’était seulement l’aperçu qui les bloquait.', en: 'Rich Presence preview: images hosted outside Discord (imgur, pinimg...) show again in the in-app preview. On your actual Discord profile they already went through the proxy; only the preview was blocking them.' }
    ]
  },
  {
    version: '0.79.1',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Rich Presence réparé : depuis le passage au hub, le compte se connectait mais l’activité n’était plus posée (la config n’était pas transmise au moment de la connexion). La présence s’applique de nouveau dès la connexion.', en: 'Rich Presence fixed: since the move to the hub, the account connected but the activity was no longer set (the config was not handed over at connect time). The presence applies again as soon as it connects.' }
    ]
  },
  {
    version: '0.79.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Voice Manager passe dans le hub : le compte principal partage la connexion du compte actif et devient un interrupteur du Selfbot Hub. Tes salons, automatisations et compteurs ne changent pas. Les comptes secondaires 24/7 restent gérés à part (ils ont chacun leur propre connexion, par nature).', en: 'Voice Manager moves into the hub: the main account shares the active account connection and becomes a Selfbot Hub toggle. Your channels, automations and counters are unchanged. The 24/7 secondary accounts stay managed separately (each has its own connection by design).' }
    ]
  },
  {
    version: '0.78.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Auto-Bump passe dans le hub : il partage la connexion du compte actif au lieu d’ouvrir la sienne, et apparaît comme interrupteur dans le Selfbot Hub. Le compte se choisit maintenant dans le Coffre (le collage de token brut est retiré, comme pour les autres modules). Tes bumps et leurs réglages ne bougent pas.', en: 'Auto-Bump moves into the hub: it shares the active account connection instead of opening its own, and shows up as a toggle in the Selfbot Hub. The account is now picked from the Vault (raw token paste removed, like the other modules). Your bumps and their settings are unchanged.' }
    ]
  },
  {
    version: '0.77.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Lot 3 des scripts selfbot dans le hub : Transfert de bans, Profil, Recherche d’utilisateur, Bot checker, Check vocal, Copieur d’emojis, Nettoyeur, Faux pings, Auto-message, Simulateur de frappe. L’interrupteur connecte le compte actif et partage sa connexion ; l’action se lance depuis la page du script.', en: 'Batch 3 of the selfbot scripts in the hub: Transfer Bans, Profile, User Search, Bot Checker, Voice Check, Emoji Copier, Cleaner, Fake Pings, Auto Message and Typing Simulator. The toggle connects the active account and shares its connection; the action itself runs from the script\'s page.' }
    ]
  },
  {
    version: '0.76.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Lot 2 des scripts selfbot en interrupteurs dans le hub : Auto DM Closer et Accueil & anti-raid. Ils partagent eux aussi la connexion du compte actif. (Leurs listes/réglages restent sur leur page.)', en: 'Batch 2 of the selfbot scripts as hub toggles: Auto DM Closer and Welcome & anti-raid. They also share the active account connection. (Their lists/settings stay on their own page.)' }
    ]
  },
  {
    version: '0.75.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Lot 1 des scripts selfbot passés en vrais interrupteurs dans le Selfbot Hub : AFK, Auto-accept amis, Auto-réactions, Rich Presence, Statut programmé et Tag de serveur. Tu les actives/coupes d’un clic sur le compte actif ; ils partagent la connexion au lieu d’en ouvrir chacun une.', en: 'Batch 1 of the selfbot scripts turned into real toggles in the Selfbot Hub: AFK, Auto-accept friends, Auto-react, Rich Presence, Timed Status and Guild Tag. Switch them on/off in one click on the active account; they share its connection instead of each opening their own.' }
    ]
  },
  {
    version: '0.74.1',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Interrupteurs (marche/arrêt) réparés pour de bon : le rail ne s’affiche plus comme un simple trait avec une boule. Les styles du bouton ne peuvent plus être supprimés ni écrasés par le reste du CSS.', en: 'On/off switches fixed for good: the track no longer shows as a bare line with a ball. The switch styles can no longer be stripped out or overridden by the rest of the CSS.' }
    ]
  },
  {
    version: '0.74.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Nouveau hub « Bots » (dans la barre, à côté du Selfbot) : un coffre de bots partagé (ajoute un token de bot une fois, utilisable par tous les scripts bot), une seule connexion par bot partagée entre les scripts, et une carte par bot avec avatar, nom, serveurs et statut en direct (bouton Aperçu). Les vrais bots, pas de risque de ban.', en: 'New "Bots" hub (in the sidebar, next to Selfbot): a shared bot vault (add a bot token once, usable by every bot script), one shared connection per bot across scripts, and a card per bot with avatar, name, servers and live status (Preview button). Real bots, no ban risk.' },
      { kind: 'feat', fr: 'Greeter (bot d’accueil) intégré au hub Bots : activable d’un interrupteur, et ses bots viennent désormais du coffre partagé. Tes bots et règles de bienvenue existants sont repris automatiquement.', en: 'Greeter (welcome bot) wired into the Bots hub: switch it on with a toggle, and its bots now come from the shared vault. Your existing bots and welcome rules are carried over automatically.' },
      { kind: 'feat', fr: 'Recherche dans le hub Bots (bots et scripts).', en: 'Search in the Bots hub (bots and scripts).' }
    ]
  },
  {
    version: '0.73.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Hub Selfbot repensé : un seul compte actif à la fois, avec Se connecter, Changer de compte et Ajouter, au lieu d’un sélecteur de compte par script. Tous les scripts activés tournent sur le compte affiché ; changer de compte y déplace automatiquement les scripts en cours. La carte profil (avatar, ID, Nitro, anneaux Serveurs / Amis) est toujours en haut.', en: 'Selfbot hub reworked: one active account at a time, with Log in, Switch account and Add, instead of a per-script account picker. Every enabled script runs on the shown account; switching accounts moves the running scripts over automatically. The profile card (avatar, ID, Nitro, Servers / Friends rings) stays on top.' }
    ]
  },
  {
    version: '0.72.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Hub Selfbot : chaque compte connecté affiche maintenant une carte profil, avatar, pseudo, ID, statut Nitro, et deux anneaux Serveurs / Amis, lus en direct sur la connexion partagée.', en: 'Selfbot hub: each connected account now shows a profile card, avatar, username, ID, Nitro status, and two rings for Servers / Friends, read live from the shared connection.' }
    ]
  },
  {
    version: '0.71.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Hub Selfbot : 8 scripts de plus passent en vrais interrupteurs on/off sur la connexion partagée (DM Logger, Honeypot, Server Message Logger, Profile Tracker, Scam Detector, Activité du serveur, Status Tracker, Suivi d’activité). Avec les 3 précédents, 11 scripts partagent maintenant une seule connexion par compte.', en: 'Selfbot hub: 8 more scripts become real on/off switches on the shared connection (DM Logger, Honeypot, Server Message Logger, Profile Tracker, Scam Detector, Server Activity, Status Tracker, User Activity). With the earlier 3, 11 scripts now share a single connection per account.' }
    ]
  },
  {
    version: '0.70.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Recherche sur l’Accueil : une barre pour retrouver un module par nom ou description, avec résultats instantanés.', en: 'Search on the Home page: a bar to find a module by name or description, with instant results.' },
      { kind: 'feat', fr: 'Le panneau Selfbot liste maintenant TOUS les scripts token : ceux branchés sur la connexion partagée (interrupteur on/off) et tous les autres, avec un raccourci pour ouvrir leur page. Ils rejoindront le hub au fil des versions.', en: 'The Selfbot panel now lists ALL token scripts: the ones wired to the shared connection (on/off switch) and every other one, with a shortcut to open its page. They will join the hub over the coming versions.' },
      { kind: 'feat', fr: 'Panneau Selfbot : recherche interne + tuiles d’aperçu (connexions, scripts actifs, comptes).', en: 'Selfbot panel: built-in search + at-a-glance tiles (connections, active scripts, accounts).' }
    ]
  },
  {
    version: '0.69.2',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Interrupteurs (toggles) cassés qui s’affichaient comme un simple trait avec une boule : ils ont maintenant une taille fixe en dur, impossible à écraser, et retrouvent leur forme de pastille partout (Réglages, modules, module Activité).', en: 'Broken toggles that showed up as a bare line with a ball: they now have a hard, fixed size that cannot collapse, and are proper pill switches again everywhere (Settings, modules, Activity module).' }
    ]
  },
  {
    version: '0.69.1',
    date: '2026-12-12',
    items: [
      { kind: 'fix', fr: 'Le panneau Selfbot a maintenant son propre raccourci en haut du menu, juste sous Accueil, au lieu d’être rangé dans le groupe Outils.', en: 'The Selfbot panel now has its own shortcut at the top of the menu, right under Home, instead of being tucked inside the Tools group.' }
    ]
  },
  {
    version: '0.69.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Nouveau panneau Selfbot : une seule connexion par compte, partagée par tous les scripts que tu actives. Fini les connexions en double sur un même compte (moins de rate limits et de risques). Tu choisis le compte et tu allumes/éteins chaque script d’un clic ; la connexion se ferme toute seule quand plus aucun script ne l’utilise.', en: 'New Selfbot panel: a single connection per account, shared by every script you switch on. No more duplicate logins on the same account (fewer rate limits and risks). Pick the account and toggle each script on/off; the connection closes itself once no script uses it.' },
      { kind: 'feat', fr: 'Premiers scripts branchés sur la connexion partagée : Ghost Ping, Journal des réactions et GIF Forwarder. Les autres seront ajoutés au panneau au fil des versions. Chaque script garde sa page pour les réglages détaillés.', en: 'First scripts wired to the shared connection: Ghost Ping, Reaction Logger and GIF Forwarder. The rest will be added to the panel over the coming versions. Each script keeps its own page for detailed settings.' }
    ]
  },
  {
    version: '0.68.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Nouvelle fenêtre « À venir » : un aperçu de ce qui est en cours ou prévu, pour voir les prochaines nouveautés en avance sans attendre la mise à jour. Elle apparaît toute seule quand la feuille de route change, et se rouvre depuis Réglages → Diagnostic.', en: 'New "Coming soon" window: a preview of what\'s in progress or planned, so you see upcoming features ahead of time without waiting for the update. It pops up on its own when the roadmap changes, and reopens from Settings → Diagnostics.' },
      { kind: 'fix', fr: 'Thème yandere : le grand message plein écran (whisper) se ferme maintenant au premier clic (ou à la première touche) au lieu d’attendre quelques secondes.', en: 'Yandere theme: the big full-screen whisper now closes on the first click (or key press) instead of waiting a few seconds.' }
    ]
  },
  {
    version: '0.67.0',
    date: '2026-12-12',
    items: [
      { kind: 'feat', fr: 'Nouveau module Speedtest : mesure ping, gigue, débit descendant et montant via les serveurs ouverts de Cloudflare. Sans compte.', en: 'New Speedtest module: measures ping, jitter, download and upload speed via Cloudflare’s open servers. No account.' },
      { kind: 'feat', fr: 'Nouveau module Honeypot : surveille des salons appâts et sanctionne (journal, suppression, exclusion, expulsion, ban) les non-autorisés qui y écrivent, avec exemptions par rôle/utilisateur.', en: 'New Honeypot module: watches bait channels and punishes (log, delete, timeout, kick, ban) non-whitelisted members who post in them, with role/user exemptions.' },
      { kind: 'feat', fr: 'Nouveau module Transfert de bans : recopie tous les bannissements d’un serveur source vers un serveur cible, avec barre de progression.', en: 'New Transfer Bans module: copies every ban from a source server to a target server, with a progress bar.' },
      { kind: 'feat', fr: 'Nouveau module Suivi d’activité (utilisateur) : journalise messages, éditions, suppressions, réactions et vocal d’utilisateurs choisis, avec serveurs exclus et webhook en option.', en: 'New User Activity Tracker module: logs messages, edits, deletes, reactions and voice of chosen users, with excluded servers and an optional webhook.' },
      { kind: 'feat', fr: 'Nouveau module Activité du serveur : flux en direct d’un serveur choisi (arrivées, départs, bans, messages, salons, rôles).', en: 'New Server Activity Viewer module: live feed of a chosen server (joins, leaves, bans, messages, channels, roles).' },
      { kind: 'feat', fr: 'Nouveau module Journal des réactions : note qui réagit et avec quoi, partout ou dans des salons choisis, retraits inclus en option.', en: 'New Reaction Logger module: notes who reacts and with what, everywhere or in chosen channels, optionally including removals.' },
      { kind: 'feat', fr: 'Nouveau module Statut programmé : fait tourner ta présence (en ligne, inactif, ne pas déranger, invisible) selon des plages horaires.', en: 'New Timed Status module: rotates your presence (online, idle, do-not-disturb, invisible) by time-of-day ranges.' },
      { kind: 'feat', fr: 'Nouveau module Simulateur de frappe : maintient l’indicateur « écrit… » dans un salon, pour une durée ou sans limite.', en: 'New Typing Simulator module: keeps the "typing…" indicator alive in a channel, for a set time or without limit.' }
    ]
  },
  {
    version: '0.66.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Nouveau module Invite Lookup : affiche les détails d’une invitation Discord (membres, boosts, tag du serveur, créateur) via l’API publique. Sans compte.', en: 'New Invite Lookup module: shows the details of a Discord invite (members, boosts, server tag, creator) via the public API. No account.' },
      { kind: 'feat', fr: 'Nouveau module Internet Status Checker : ping un domaine ou une IP pour savoir s’il répond, avec la latence. Sans compte.', en: 'New Internet Status Checker module: pings a domain or IP to see if it answers, with latency. No account.' },
      { kind: 'feat', fr: 'Nouveau module Payment Info : garde tes identifiants de paiement et prépare un bloc d’instructions prêt à coller. Sans compte.', en: 'New Payment Info module: keeps your payment handles and builds a ready-to-paste instructions block. No account.' },
      { kind: 'feat', fr: 'Nouveau module Scam Detector : repère les comptes compromis qui spamment des pièces jointes dans plusieurs salons (arnaques) et réagit (blocage, suppression, kick, ban selon tes permissions).', en: 'New Scam Detector module: spots compromised accounts spamming attachments across many channels (scams) and reacts (block, delete, kick, ban where you have permission).' },
      { kind: 'feat', fr: 'Nouveau module Status Tracker : suit les changements de présence (en ligne, absent, ne pas déranger) des utilisateurs choisis, avec webhook en option.', en: 'New Status Tracker module: follows presence changes (online, idle, do-not-disturb) of chosen users, with an optional webhook.' },
      { kind: 'feat', fr: 'Nouveau module Profile Tracker : enregistre les changements d’avatar des utilisateurs choisis (ancien et nouveau) sur le disque.', en: 'New Profile Tracker module: saves avatar changes of chosen users (old and new) to disk.' },
      { kind: 'feat', fr: 'Nouveau module Server Message Logger : recopie les messages supprimés, édités et supprimés en masse des serveurs choisis vers un webhook.', en: 'New Server Message Logger module: mirrors deleted, edited and bulk-deleted messages from chosen servers to a webhook.' }
    ]
  },
  {
    version: '0.65.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Nouveau module DM Logger : recopie tes MP reçus (et les messages supprimés ou édités) vers un webhook Discord.', en: 'New DM Logger module: mirrors your incoming DMs (plus deleted and edited messages) to a Discord webhook.' },
      { kind: 'feat', fr: 'Nouveau module Emoji Copier : copie les emojis personnalisés d’un serveur vers un autre où tu peux les gérer, avec filtre statiques/animés et barre de progression.', en: 'New Emoji Copier module: copies custom emojis from one server to another where you can manage them, with a static/animated filter and a progress bar.' },
      { kind: 'feat', fr: 'Nouveau module Ghost Ping Logger : quand une mention qui te concernait est supprimée, envoie une alerte vers un webhook.', en: 'New Ghost Ping Logger module: when a mention aimed at you is deleted, sends an alert to a webhook.' },
      { kind: 'feat', fr: 'Nouveau module GIF Forwarder : transfère automatiquement les GIF (tenor, giphy, .gif) vers un salon choisi, avec liste de salons ignorés.', en: 'New GIF Forwarder module: auto-forwards GIFs (tenor, giphy, .gif) to a chosen channel, with an ignored-channels list.' },
      { kind: 'feat', fr: 'Nouveau module Guild Tag Changer : fait tourner ton tag de serveur actif dans une liste, sur un minuteur, avec application manuelle.', en: 'New Guild Tag Changer module: rotates your active server tag through a list on a timer, with manual apply.' },
      { kind: 'feat', fr: 'Nouveau module Global User Search : cherche n’importe quel utilisateur par ID et affiche son profil public (bannière, badges, couleurs, bio, âge du compte).', en: 'New Global User Search module: looks up any user by ID and shows their public profile (banner, badges, colors, bio, account age).' },
      { kind: 'feat', fr: 'Nouveau module Get Profile : rend le profil d’un utilisateur en carte PNG (bannière, avatar, badges, bio, date). Image statique.', en: 'New Get Profile module: renders a user profile as a PNG card (banner, avatar, badges, bio, date). Static image.' }
    ]
  },
  {
    version: '0.64.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Nouveau module Auto React : réagit automatiquement, soit en miroir quand quelqu’un met un de tes emojis, soit sur chaque message d’un utilisateur ciblé (jusqu’à 5 emojis, filtres par serveur et salons).', en: 'New Auto React module: reacts automatically, either mirroring when someone adds one of your emojis, or on every message from a target user (up to 5 emojis, server and channel filters).' },
      { kind: 'feat', fr: 'Nouveau module Bot Checker : scanne un serveur et liste tous ses bots avec rôles, permissions clés, statut admin et dates. Lecture seule.', en: 'New Bot Checker module: scans a server and lists all its bots with roles, key permissions, admin status and dates. Read-only.' },
      { kind: 'feat', fr: 'Nouveau module Auto Message Sender : envoie un message en boucle dans un salon à intervalle réglable, avec démarrage/arrêt par tâche.', en: 'New Auto Message Sender module: repeats a message into a channel on a set interval, with per-task start/stop.' },
      { kind: 'feat', fr: 'Nouveau module Check VC : dit si un utilisateur est connecté à un salon vocal et dans quel serveur.', en: 'New Check VC module: tells you if a user is in a voice channel and in which server.' },
      { kind: 'feat', fr: 'Nouveau module Crypto TX Checker : vérifie une transaction BTC, ETH, LTC, DOGE, DASH, BCH (token BlockCypher) ou Solana par son hash. Sans compte Discord.', en: 'New Crypto TX Checker module: looks up a BTC, ETH, LTC, DOGE, DASH, BCH (BlockCypher token) or Solana transaction by its hash. No Discord account needed.' }
    ]
  },
  {
    version: '0.63.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Server Studio : l’export du blueprint inclut maintenant les id des salons et des rôles. À l’application, les permissions sont posées sur les salons existants ciblés par leur id (fiable même si un nom a changé), sans rien supprimer ni recréer. Flux : Exporter la structure, ajuster les blocs "overwrites", recoller et Appliquer : ça édite les perms en place.', en: 'Server Studio: blueprint export now includes channel and role ids. On apply, permissions are set on existing channels targeted by id (reliable even if a name changed), without deleting or recreating anything. Flow: Export the structure, tweak the "overwrites" blocks, paste back and Apply: it edits permissions in place.' }
    ]
  },
  {
    version: '0.62.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Server Studio : le blueprint gère maintenant les permissions de salon. Chaque salon peut porter un bloc "overwrites" (par nom de rôle, avec allow/deny) ; à l’application elles sont posées même sur les salons déjà existants. L’export de la structure actuelle inclut automatiquement ces permissions, donc tu peux configurer un serveur à la main puis le rejouer ailleurs.', en: 'Server Studio: the blueprint now handles channel permissions. Each channel can carry an "overwrites" block (by role name, with allow/deny); on apply they are set even on channels that already exist. Exporting the current structure now includes these permissions, so you can set a server up by hand then replay it elsewhere.' }
    ]
  },
  {
    version: '0.61.1',
    date: '2026-12-11',
    items: [
      { kind: 'fix', fr: 'Server Studio : l’édition (rôle, salon, membre) affiche maintenant l’erreur exacte si Discord refuse (permissions du compte, hiérarchie des rôles) au lieu de se fermer comme si c’était fait. Le blueprint explique quand il n’a rien créé parce que tout existe déjà (comparé par nom).', en: 'Server Studio: editing (role, channel, member) now shows the exact error when Discord refuses (account permissions, role hierarchy) instead of closing as if done. The blueprint now explains when it created nothing because everything already exists (matched by name).' },
      { kind: 'fix', fr: 'Boutons sélecteurs (Segmented) retravaillés : pastilles plus nettes, état actif plus lisible avec une lueur d’accent, effet au survol et au clic.', en: 'Segmented selector buttons reworked: crisper pills, clearer active state with an accent glow, hover and press feedback.' }
    ]
  },
  {
    version: '0.61.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Cinq nouveaux modules portés depuis des scripts selfbot : AFK auto-réponse (répond en DM/mention quand tu es absent, pool de réponses, cooldown, statut), Auto-accept amis (accepte les demandes d’ami + DM de bienvenue), Auto DM Closer (ferme ou bloque auto les DM d’une liste), Fake Pings (faux compteur de mentions, risqué) et Account Cleaner (retirer amis, quitter serveurs/groupes, supprimer tes messages, destructif).', en: 'Five new modules ported from selfbot scripts: AFK auto-reply (replies in DM/mention while away, response pool, cooldown, status), Auto-accept friends (accepts friend requests + welcome DM), Auto DM Closer (auto-closes or blocks DMs from a list), Fake Pings (fake mention counter, risky) and Account Cleaner (remove friends, leave servers/groups, delete your messages, destructive).' }
    ]
  },
  {
    version: '0.60.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Voice Manager fortement enrichi : télémétrie (chrono de session en direct, temps total cumulé, historique des salons fréquentés), automatisations (reconnexion auto si on te drop, partir si seul, suivre un membre, minuteur de déconnexion), multi-comptes (sélectionne des comptes du coffre et fais-les rejoindre/quitter un même vocal d’un coup), liste des participants avec leur état, et vrai Go Live via op 18/22.', en: 'Voice Manager greatly expanded: telemetry (live session clock, cumulative total time, channel history), automation (auto-reconnect on drop, leave when alone, follow a member, disconnect timer), multi-account (pick vault accounts and bulk join/leave one channel), a participants list with their state, and real Go Live via op 18/22.' }
    ]
  },
  {
    version: '0.59.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Nouveau module Accueil & anti-raid : accueille les nouveaux membres d’un serveur (message dans un salon ou en MP, avec {user}/{username}/{server}/{count}) et détecte les vagues d’arrivées pour alerter, expulser ou bannir automatiquement les raids. Filtre aussi les comptes trop récents. Compteurs en direct (arrivées, accueillis, sanctionnés) et journal.', en: 'New Welcome & anti-raid module: greets new server members (channel message or DM, with {user}/{username}/{server}/{count}) and detects join floods to alert, kick or ban raids automatically. Also filters too-young accounts. Live counters (joins, greeted, actioned) and a log.' }
    ]
  },
  {
    version: '0.58.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Server Studio : édition en direct. Tu peux maintenant modifier les rôles existants (nom, couleur, affichage séparé, mentionnable, permissions), renommer les salons et régler leur sujet, et gérer les membres (renommer leur pseudo sur le serveur, leur donner ou retirer des rôles). Tout se fait depuis les onglets Rôles, Channels et Membres via le petit crayon.', en: 'Server Studio: live editing. You can now modify existing roles (name, color, hoist, mentionable, permissions), rename channels and set their topic, and manage members (rename their server nickname, add or remove roles). All from the Roles, Channels and Members tabs via the pencil button.' }
    ]
  },
  {
    version: '0.57.3',
    date: '2026-12-11',
    items: [
      { kind: 'fix', fr: 'Server Studio : l’import de blueprint explique maintenant précisément ce qui cloche (erreur JSON exacte, ou champ version/channels manquant) au lieu d’un simple "JSON invalide", et tolère un collage avec des ``` ou un BOM.', en: 'Server Studio: blueprint import now explains exactly what is wrong (precise JSON error, or missing version/channels field) instead of a plain "Invalid JSON", and tolerates a paste with ``` fences or a BOM.' }
    ]
  },
  {
    version: '0.57.2',
    date: '2026-12-11',
    items: [
      { kind: 'fix', fr: 'Boutons de sélection (type d’activité RP, statut, etc.) qui débordaient quand il y avait beaucoup d’options ou des libellés longs : ils passent maintenant proprement à la ligne. Petits boutons du chrono retravaillés.', en: 'Segmented buttons (RP activity type, status, etc.) that overflowed with many options or long labels now wrap cleanly. Timer mini-buttons reworked.' }
    ]
  },
  {
    version: '0.57.1',
    date: '2026-12-11',
    items: [
      { kind: 'fix', fr: 'Server Studio : les blueprints avec des couleurs de rôle en hexadécimal (ex. "#8B1538") sont maintenant acceptés, plus besoin de les convertir en nombre. Les champs de rôle manquants prennent des valeurs par défaut.', en: 'Server Studio: blueprints with hex role colors (e.g. "#8B1538") are now accepted, no need to convert them to a number. Missing role fields fall back to defaults.' }
    ]
  },
  {
    version: '0.57.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Server Studio : enregistre tes tokens (bot ou selfbot), chiffrés par Windows. Reconnecte-toi en un clic depuis la liste, plus besoin de recoller le token à chaque fois.', en: 'Server Studio: save your tokens (bot or selfbot), Windows-encrypted. Reconnect in one click from the list, no need to paste the token every time.' },
      { kind: 'fix', fr: 'Server Studio : la barre d’onglets qui débordait passe maintenant à la ligne, et les noms longs ne poussent plus la mise en page.', en: 'Server Studio: the overflowing tab bar now wraps, and long names no longer push the layout.' }
    ]
  },
  {
    version: '0.56.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Nouveau module Voice Manager : connecte un compte, rejoins un salon vocal par son ID, et gère en direct micro, casque, stream (Go Live) et caméra avec des interrupteurs. Quitte le vocal en un clic.', en: 'New Voice Manager module: connect an account, join a voice channel by its ID, and live-manage mic, headset, stream (Go Live) and camera with toggles. Leave the channel in one click.' }
    ]
  },
  {
    version: '0.55.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Webhook Studio : supprimer un webhook par URL. Colle le lien complet, un clic, et le webhook est détruit sur Discord.', en: 'Webhook Studio: delete a webhook by URL. Paste the full link, one click, and the webhook is destroyed on Discord.' },
      { kind: 'fix', fr: 'Barres de défilement plus jolies : piste discrète, pouce arrondi qui s’éclaire au survol.', en: 'Nicer scrollbars: subtle track, rounded thumb that brightens on hover.' }
    ]
  },
  {
    version: '0.54.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Faux jeux : catégorie Favoris. Épingle les jeux qui reviennent souvent (HSR, AKE…) et relance-les en un clic sans retaper le nom, avec un bouton quête rapide. Les favoris apparaissent aussi en premier dans le sélecteur du mode quête.', en: 'Fake games: Favorites category. Pin the games that come back often (HSR, AKE…) and relaunch them in one click without retyping the name, with a quick quest button. Favorites also show first in the quest mode picker.' }
    ]
  },
  {
    version: '0.53.0',
    date: '2026-12-11',
    items: [
      { kind: 'feat', fr: 'Présence Darling : vraie Rich Presence complète. Ajoute une grande et une petite image (avec texte au survol), jusqu’à 2 boutons, un chrono (début/fin) et un compteur de groupe, comme la carte « Joue à Valorant ». Il suffit de coller un Application ID Discord (gratuit) pour tout débloquer.', en: 'Darling Presence: full Rich Presence. Add a large and a small image (with hover text), up to 2 buttons, a timer (start/end) and a party counter, like the "Playing Valorant" card. Just paste a (free) Discord Application ID to unlock everything.' }
    ]
  },
  {
    version: '0.52.2',
    date: '2026-12-11',
    items: [
      { kind: 'fix', fr: 'Présence Darling : les étapes de connexion (en ligne, erreur, raison) sont maintenant écrites dans richpresence.log pour diagnostiquer quand elle ne s’affiche pas. Rappel : il faut activer le grand interrupteur sur la page Présence pour qu’elle apparaisse sur Discord.', en: 'Darling Presence: connection steps (online, error, reason) are now written to richpresence.log to diagnose when it does not show. Reminder: turn on the master switch on the Presence page for it to appear on Discord.' }
    ]
  },
  {
    version: '0.52.1',
    date: '2026-12-10',
    items: [
      { kind: 'fix', fr: 'Interrupteurs (toggles) qui s’écrasaient à côté d’un texte long : le bouton garde sa taille et la pastille coulisse correctement.', en: 'Toggles that got squished next to a long text: the switch keeps its size and the knob slides correctly.' },
      { kind: 'fix', fr: 'Personnalisation du bot : le sélecteur d’image s’ouvre devant la fenêtre, et les actions (pseudo, avatar, bannière, présence) sont tracées dans twitch.log pour diagnostiquer.', en: 'Bot customization: the image picker opens in front of the window, and actions (username, avatar, banner, presence) are logged in twitch.log for diagnosis.' }
    ]
  },
  {
    version: '0.52.0',
    date: '2026-12-10',
    items: [
      { kind: 'feat', fr: 'Notif Twitch : personnalisation complète de chaque bot. Change le pseudo, l’avatar, la bannière, le statut (en ligne/absent/ne pas déranger/invisible) et l’activité (Joue à, Diffuse, Écoute…). Liste aussi les serveurs du bot avec un bouton pour l’en faire sortir.', en: 'Twitch Notif: full customization per bot. Change the username, avatar, banner, status (online/idle/dnd/invisible) and activity (Playing, Streaming, Listening…). Also lists the bot’s servers with a button to make it leave.' },
      { kind: 'fix', fr: 'Plus aucun tiret long dans toute l’app (préférence de style).', en: 'No more long dashes anywhere in the app (style preference).' }
    ]
  },
  {
    version: '0.51.0',
    date: '2026-12-10',
    items: [
      { kind: 'feat', fr: 'Notif Twitch : option « Garder les bots en ligne », tes bots affichent la pastille verte (+ une activité type « Regarde les lives 👀 ») tant que Darling est ouvert. Les alertes marchaient déjà sans, mais le bot restait gris.', en: 'Twitch Notif: "Keep bots online" option, your bots show the green online dot (+ an activity like "Watching streams 👀") while Darling is open. Alerts already worked without it, but the bot stayed grey.' }
    ]
  },
  {
    version: '0.50.0',
    date: '2026-12-10',
    items: [
      { kind: 'feat', fr: 'Nouveau module Présence : affiche une activité custom sur ton profil Discord (ex. « Diffuse Darling » vers ton Twitch), automatiquement au lancement. Entièrement personnalisable (type, nom, lien, statut) et désactivable d’un clic. Ne touche jamais ton pseudo/avatar/bio.', en: 'New Presence module: show a custom activity on your Discord profile (e.g. "Streaming Darling" to your Twitch), automatically on launch. Fully customizable (type, name, link, status) and switchable off in one click. Never touches your name/avatar/bio.' }
    ]
  },
  {
    version: '0.49.1',
    date: '2026-12-10',
    items: [
      { kind: 'fix', fr: 'Correctif majeur : plusieurs modules (Server Studio, Planificateur, Amis, Sauvegarde, Onliner, Quick Msg…) plantaient avec « Cannot read … getState ». En cause : le module Planificateur entrait en conflit avec une fonction interne de Chromium, ce qui cassait tous les modules chargés après lui. Corrigé, et le chargement est désormais blindé contre ce type de conflit.', en: 'Major fix: several modules (Server Studio, Scheduler, Friends, Backup, Onliner, Quick Msg…) crashed with "Cannot read … getState". Cause: the Scheduler module collided with a built-in Chromium name, which broke every module loaded after it. Fixed, and module loading is now hardened against this kind of collision.' },
      { kind: 'fix', fr: 'Gestionnaire de serveurs / Stats : fin des faux « Discord ne répond pas (timeout) » sur les gros comptes (délai élargi + réutilisation de la connexion au lieu d’en rouvrir une).', en: 'Server Manager / Stats: no more false "Discord not responding (timeout)" on large accounts (longer wait + reuses the existing connection instead of opening a new one).' }
    ]
  },
  {
    version: '0.49.0',
    date: '2026-12-10',
    items: [
      { kind: 'feat', fr: 'Nouveau module Sauvegarde : exporte toute ta config (réglages, coffre, webhooks, planifs, stats, templates…) dans un fichier, et restaure-la.', en: 'New Backup module: export all your config (settings, vault, webhooks, schedules, stats, templates…) to a file, and restore it.' }
    ]
  },
  {
    version: '0.48.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module Gestionnaire d’amis : liste amis et demandes (reçues/envoyées/bloqués), accepte, refuse, retire en masse, débloque.', en: 'New Friend Manager module: lists friends and requests (incoming/outgoing/blocked), accept, decline, bulk-remove, unblock.' }
    ]
  },
  {
    version: '0.47.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module Planificateur : programme des messages à envoyer plus tard (une fois, chaque jour, ou toutes les N minutes), par compte et par salon.', en: 'New Scheduler module: schedule messages to send later (once, daily, or every N minutes), per account and channel.' }
    ]
  },
  {
    version: '0.46.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Statistiques : classement de ton activité par serveur + export CSV.', en: 'Statistics: per-server activity leaderboard + CSV export.' },
      { kind: 'feat', fr: 'Statistiques : graphe multi-lignes quand « Tout » est sélectionné (envoyés/vus/réagis/pings superposés).', en: 'Statistics: multi-line chart when "All" is selected (sent/seen/reacted/pings overlaid).' }
    ]
  },
  {
    version: '0.45.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module Webhook Studio : enregistre tes webhooks, envoie messages/embeds avec pseudo + avatar personnalisés (ou JSON brut), teste-les, et garde un journal d’envoi.', en: 'New Webhook Studio module: save your webhooks, send messages/embeds with custom username + avatar (or raw JSON), test them, and keep a send log.' }
    ]
  },
  {
    version: '0.44.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module Gestionnaire de serveurs : liste tous les serveurs d’un compte (date d’arrivée, nombre de membres), tri et recherche, et quitte-les en masse.', en: 'New Server Manager module: lists all of an account’s servers (join date, member count), sort and search, and bulk-leave them.' }
    ]
  },
  {
    version: '0.43.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module Statistiques : par compte, le nombre de messages envoyés/vus, réactions, pings et serveurs rejoints, avec un graphe dans le temps (24 h / 7 j / 30 j).', en: 'New Statistics module: per account, messages sent/seen, reactions, pings and server joins, with a chart over time (24h / 7d / 30d).' },
      { kind: 'feat', fr: 'Suivi en direct en arrière-plan + journal d’activité par minute (seuls les nombres sont stockés, jamais le contenu).', en: 'Live background tracking + per-minute activity log (only numbers stored, never content).' }
    ]
  },
  {
    version: '0.42.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouvelle page Documentation : ce que tu peux faire + comment créer ton propre module (avec sa carte).', en: 'New Documentation page: what you can do + how to build your own module (with its card).' },
      { kind: 'fix', fr: 'Logo de l’app qui ne s’affichait pas dans la version installée.', en: 'App logo that did not show in the installed build.' }
    ]
  },
  {
    version: '0.41.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Fenêtre « Nouveautés » : à chaque mise à jour, tu vois ce que la version apporte.', en: 'A "What\'s new" window: every update shows what it brings.' },
      { kind: 'feat', fr: 'Diagnostic : statut de mise à jour en direct (vérification, version trouvée, erreur).', en: 'Diagnostics: live update status (checking, version found, error).' }
    ]
  },
  {
    version: '0.40.1',
    date: '2026-12-09',
    items: [
      { kind: 'fix', fr: 'Mises à jour vérifiées bien plus souvent (toutes les 10 min + au retour sur l’app).', en: 'Updates checked far more often (every 10 min + when the app regains focus).' }
    ]
  },
  {
    version: '0.40.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Nouveau module JSON Studio : formate, valide et explore du JSON (arbre repliable).', en: 'New JSON Studio module: format, validate and explore JSON (collapsible tree).' }
    ]
  },
  {
    version: '0.39.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Navigation réorganisée en 7 sections plus claires.', en: 'Navigation reorganised into 7 clearer sections.' }
    ]
  },
  {
    version: '0.38.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Ctrl+K devient une vraie palette de commandes (changer de thème, langue, ouvrir les journaux…).', en: 'Ctrl+K becomes a real command palette (switch theme, language, open logs…).' }
    ]
  },
  {
    version: '0.37.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Notifications en toast (haut-droite) pour les alertes des modules et les erreurs.', en: 'Toast notifications (top-right) for module alerts and errors.' }
    ]
  },
  {
    version: '0.36.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: '4 nouveaux thèmes : Obsidian, Midnight, Cyber, Crimson.', en: '4 new themes: Obsidian, Midnight, Cyber, Crimson.' }
    ]
  },
  {
    version: '0.35.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Coffre : cookie + pseudo par compte, avec un tuto pour récupérer ses cookies.', en: 'Vault: cookie + username per account, with a guide to grab your cookies.' },
      { kind: 'feat', fr: 'Journaux ultra-détaillés par module (ex. questfarm.log).', en: 'Ultra-detailed per-module logs (e.g. questfarm.log).' }
    ]
  },
  {
    version: '0.31.0',
    date: '2026-12-09',
    items: [
      { kind: 'feat', fr: 'Mises à jour automatiques (différentielles) + journaux de diagnostic.', en: 'Automatic (differential) updates + diagnostic logs.' }
    ]
  }
]

/** Compare two dotted versions. >0 if a>b, <0 if a<b, 0 if equal. */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Entries strictly newer than `since` (exclusive), newest first. */
export function changesSince(since: string): ChangeEntry[] {
  return CHANGELOG.filter((e) => cmpVersion(e.version, since) > 0)
}
