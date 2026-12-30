# Darling ♡

An all-in-one desktop app (Electron + React + TypeScript + Tailwind) that bundles **89 Discord
modules** behind **one unified, themeable shell**: a frameless window with a sidebar, a custom
title bar, a sober default theme and a toggleable **yandere** skin.

**🌐 Language / Langue : [English](#english) · [Français](#français)**

> **Independent project. Not affiliated with Discord Inc.**

**Web app / App web : [kda-sparkle.github.io/darling](https://kda-sparkle.github.io/darling/) · [open the app](https://kda-sparkle.github.io/darling/app/)**

---

## 📸 Aperçu / Screenshots

| Thème sobre · *sober theme* | Thème yandere ♡ |
|:--:|:--:|
| ![Dashboard, sober theme](docs/screenshots/dashboard-sober.png) | ![Dashboard, yandere theme](docs/screenshots/dashboard-yandere.png) |

<details>
<summary><b>Plus de captures · More screenshots</b></summary>

<br>

| | |
|:--:|:--:|
| **Badges** (profil live)<br>![Badges](docs/screenshots/badges-sober.png) | **Quest Farm**<br>![Quest Farm](docs/screenshots/questfarm-sober.png) |
| **Auto-Bump**<br>![Auto-Bump](docs/screenshots/autobump-sober.png) | **Suivi de quêtes · Tracker**<br>![Tracker](docs/screenshots/tracker-sober.png) |
| **Réglages · Settings**<br>![Settings](docs/screenshots/settings-sober.png) | **Réglages, yandere**<br>![Settings yandere](docs/screenshots/settings-yandere.png) |
| **Badges, yandere**<br>![Badges yandere](docs/screenshots/badges-yandere.png) | **Twitch Notif**<br>![Twitch Notif](docs/screenshots/twitch-sober.png) |
| **Greeter** (bot de bienvenue)<br>![Greeter](docs/screenshots/greeter-sober.png) | **Checker de pseudos**<br>![Username Checker](docs/screenshots/checker-sober.png) |
| **Token Onliner**<br>![Token Onliner](docs/screenshots/onliner-sober.png) | **Quick Messages**<br>![Quick Messages](docs/screenshots/quickmsg-sober.png) |
| **Embed Studio**<br>![Embed Studio](docs/screenshots/embed-sober.png) | **Workspaces / Profils**<br>![Workspaces](docs/screenshots/workspaces-sober.png) |
| **Theme Workshop**<br>![Theme Workshop](docs/screenshots/themes-sober.png) | **Archive de messages**<br>![Message Archive](docs/screenshots/archive-sober.png) |

</details>

---

## English

### ⚠️ Read first

The modules marked **†** below (58 of the 89) act on your account with your **user token**.
That is a *selfbot*, it is **against Discord's Terms of Service**, and it can get your account
**banned**. Use a secondary account, and use at your own risk. The **Username Checker** uses no
account but hammers Discord's registration endpoint (ToS-aggressive, your IP may get temporarily
rate-limited). Everything runs locally on your machine, no data is sent anywhere.

### ✨ Features

- **Unified shell**: frameless window, custom title bar, collapsible sidebar grouped by category,
  a home dashboard with module cards, bilingual UI (English / French) applied app-wide.
- **Themes**: a sober default and a full **yandere** skin (tracking eyes, glitch text, cracks,
  blood drips, a knife cursor, whispers, heartbeat pulse), plus a **Theme Workshop** to build your
  own with a live full-app preview. Six accent colors, compact mode and reduced-motion respected.
- **Encrypted token vault**: add / reveal / remove Discord tokens, encrypted with the OS key store
  (`safeStorage` → DPAPI on Windows). The blob is useless without your Windows session.
- **Durable login**: connect an account once through an in-app Discord login window; the session is
  kept (encrypted, per account) so the app can **re-mint a dead token silently**, without a
  password. If Discord invalidates a token mid-session, the app reconnects on its own (with an
  anti-loop guard). Pasting a raw token stays available as an option.
- **Selfbot hub**: one live connection per account, shared by every selfbot module, with an on/off
  panel per module. **Bots hub**: real Discord bots with a shared vault and one gateway per bot.
- **TTS Bot** (beta): your bot reads messages aloud in the voice channel, with 9 free French voices computed on your computer
  (Estelle HD included), optional arrival and departure announcements and `/help` for members.
- **My Profile**: sign in with your real Discord account (OAuth) to show your badges and presence;
  the owner gets a moderation panel.
- **Cross-platform**: Windows installer and Linux builds (AppImage, .deb, .pacman), plus a **web
  app / PWA** for phones.

### 🧩 Modules (89, grouped by category)

Names match the in-app sidebar. **†** = acts with your user token (selfbot). The authoritative,
always-current list lives in the app itself (`src/shared/modules.ts`).

**Presence** (10): Activity (RPC), Fake Games, Token Onliner †, Statistics †, Presence †, Dynamic
Values, Lyrics, Voice Manager †, Guild Tag Changer †, Timed Status †

**Automation** (16): Quest Farm †, Badges †, Auto-Bump †, Scheduler †, AFK auto-reply †,
Auto-accept friends †, Auto React †, GIF Forwarder †, Random Nickname †, Auto Delete †, Ping Auto
Read †, Auto Responder †, Ticket Replier †, UwU Farm †, Giveaway Joiner †, Scheduled Commands †

**Server & community** (11): Greeter (real bot), TTS Bot (real bot), Server Studio, Server Manager †
(selfbot), Welcome & anti-raid †, Emoji Copier †, Transfer Bans †, Server Analytics †, Server
Clone †, Ticket Manager (real bot), Server Manager (Bots hub, real bots)

**Communication** (7): Quick Messages, Embed Studio, Webhook Studio, Auto DM Closer †, Auto Message
Sender †, DM Logger †, Server Message Logger †

**Tools & data** (33): Quest Tracker, DB Search, Username Checker, Message Archive, Friend Manager †,
Backup, GIF Favorites Transfer †, Fake Pings †, Account Cleaner †, Bot Checker †, Check VC †, Crypto
TX Checker, Global User Search †, Get Profile †, Invite Lookup, Internet Status Checker, Payment
Info, Speedtest, Typing Simulator †, DM Purge †, Privacy Sweep †, Session Guard †, Valorant Fetcher,
Steam Key Redeemer †, Channel Export †, ID Collector †, Command Library †, Message Wiper †, Selfbot
(hub) †, Bots (hub), Phone Link, JSON Studio, Module Manager

**Alerts** (10): Twitch Notif (real bot), Ghost Ping Logger †, Scam Detector †, Status Tracker †,
Profile Tracker †, Honeypot †, User Activity Tracker †, Server Activity Viewer †, Reaction Logger †,
Notification Center

**Customization** (2): Profiles, Theme Workshop

### 🔒 Security & privacy

**Where credentials live.** Your account tokens are stored locally in an encrypted vault
(`%AppData%/Darling/data/vault.json`), each one sealed with the OS key store (`safeStorage` → DPAPI on
Windows), written atomically with a `.bak` and `0600` permissions. A DPAPI blob is tied to your
Windows session: copied to another machine or another Windows user, it is unreadable. Session cookies
live in a per-account encrypted Electron partition. Real-bot tokens use a **separate** vault
(`%AppData%/Darling/bots/vault.json`), and bot modules never read the selfbot vault.

**What never leaks.** Tokens are never written in plaintext, never returned to the UI (except an
explicit "reveal" you trigger), never sent over the phone link (only states and toggles cross it,
end-to-end encrypted), and are stripped from logs. Everything runs on your machine; the only thing
that leaves it is the optional Discord sign-in for "My Profile", handled by an external backend that
lives outside this repository. Token-based modules read a token only for the account they act on, and
only while they run.

**Honest limits.** A token has to be decrypted in the main process while an account is connected, as
in any app that uses it; it stays in that process, out of reach of the renderer and other devices.
DPAPI protects against another machine or Windows user, not against malware already running under your
own session, exactly like Discord itself or your browser. Modules share one process, so the barrier
between them is architectural (each reads only what it needs), not an OS sandbox.

**Token import extractor.** The **"import from installed Discord"** extractor is deliberately **not**
shipped with the source: it lives in `token-local-import.cjs` at the project root, is **git-ignored**,
and is loaded at runtime only if present. Keeping it out of the repository is the real safeguard
against handing token-grabber code to others; source obfuscation is not. If the file is absent, the
"import from Discord" button is simply hidden.

### 🛠️ Develop

Requires Node.js ≥ 20 and npm.

```powershell
npm install
# if npm skipped install scripts, fetch the Electron binary + esbuild:
node node_modules/electron/install.js
node node_modules/esbuild/install.js

npm run dev        # electron-vite dev with hot reload
npm run typecheck  # strict TypeScript (main / preload / shared + renderer)
npm run build      # typecheck + production bundles in out/
npm run dist       # build + installer (Windows NSIS; Linux AppImage/.deb/.pacman)
```

### 🏗️ Architecture

```
src/
  main/        Electron main process (window, IPC, settings store, token vault,
               selfbot hub + bots hub, Discord identity)
  preload/     context-isolated bridges → window.api / window.identity / …
  shared/      code shared by main + renderer (module registry, settings, i18n, IPC)
  renderer/    React UI (shell, pages, components, styles)
mobile/        Capacitor wrapper for the web app / PWA
site/          landing page + hosted web app
build/         app icon used by the installer
resources/     runtime assets (window icon, fake-game stub exe)
```

Each tool is a **module** registered in `src/shared/modules.ts`; the sidebar, dashboard and routing
are generated from that list. Selfbot modules share one connection per account through the selfbot
hub; real-bot modules share the bots hub. Each module keeps its own IPC namespace and preload
bridge; the suite owns the title bar, sidebar, theme, accent and language.

### 🙏 Credits

TTS Bot local voice: **Pocket TTS**, © Kyutai. Model under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), engine under MIT,
Estelle and Javert voices under CC0. Numbers written out by **verbalis** (Software Mansion, MIT).
Jeanne, Lison, Odile, Robin, Gustave and Timothée voices: **Supertonic 3**, © 2026 Supertone Inc., [Open RAIL-M](licences/supertonic-3-OpenRAIL-M.txt)
(files converted and compressed by k2-fsa), run by **ONNX Runtime** (Microsoft, MIT). Voices are computer-generated.
Details: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

### 📄 License & disclaimer

Source-available, but **not open source**: the code is public so you can read and audit it, yet
**all rights are reserved**. You may read it and run it for personal, non-commercial use; you may
**not** copy, modify, redistribute, resell or reuse it in another project without written
permission. The **"Darling"** name, logo and branding are reserved. See [`LICENSE`](LICENSE).

Personal project, provided **as is**, with no warranty. Not affiliated with, endorsed by, or
connected to Discord Inc. You are solely responsible for how you use it.

---

## Français

### ⚠️ À lire d'abord

Les modules marqués **†** ci-dessous (58 des 89) agissent sur ton compte avec ton **token
utilisateur**. C'est un *selfbot*, c'est **contraire aux Conditions d'utilisation de Discord**, et
ça peut faire **bannir** ton compte. Utilise un compte secondaire, à tes risques et périls. Le
**Checker de pseudos** n'utilise aucun compte mais sollicite en boucle l'endpoint d'inscription de
Discord (agressif vis-à-vis des CGU, ton IP peut être temporairement limitée). Tout fonctionne
**localement** sur ta machine, aucune donnée n'est envoyée nulle part.

### ✨ Fonctionnalités

- **Interface unifiée** : fenêtre sans cadre, barre de titre personnalisée, barre latérale repliable
  groupée par catégorie, un tableau de bord d'accueil avec des cartes de modules, UI bilingue
  (français / anglais) appliquée à toute l'app.
- **Thèmes** : un thème sobre par défaut et un vrai thème **yandere** (yeux qui suivent la souris,
  texte qui glitche, fissures, gouttes de sang, curseur en couteau, chuchotements, battement de
  cœur), plus un **Theme Workshop** pour créer le tien avec un aperçu live sur toute l'app. Six
  couleurs d'accent, mode compact et mouvement réduit respectés.
- **Coffre à tokens chiffré** : ajouter / révéler / supprimer des tokens Discord, chiffrés avec le
  trousseau de l'OS (`safeStorage` → DPAPI sous Windows). Le blob est inutilisable sans ta session
  Windows.
- **Bot TTS** (bêta) : ton bot lit les messages dans le salon vocal, avec 9 voix françaises gratuites calculées sur ton ordinateur
  (dont Estelle HD), l’annonce des arrivées et départs au choix et `/help` pour les membres.
- **Connexion durable** : connecte un compte une seule fois via une fenêtre de connexion Discord
  intégrée ; la session est conservée (chiffrée, par compte), ce qui permet à l'app de **re-générer
  un token mort en silence**, sans mot de passe. Si Discord invalide un token en cours de session,
  l'app se reconnecte toute seule (avec un garde anti-boucle). Coller un token brut reste possible
  en option.
- **Hub selfbot** : une seule connexion live par compte, partagée par tous les modules selfbot, avec
  un panneau on/off par module. **Hub Bots** : de vrais bots Discord avec un coffre partagé et une
  gateway par bot.
- **Mon profil** : connecte-toi avec ton vrai compte Discord (OAuth) pour afficher tes badges et ta
  présence ; l'administrateur dispose d'un panneau de modération.
- **Multiplateforme** : installateur Windows et builds Linux (AppImage, .deb, .pacman), plus une
  **web app / PWA** pour téléphone.

### 🧩 Modules (89, groupés par catégorie)

Les noms correspondent à la barre latérale de l'app. **†** = agit avec ton token utilisateur
(selfbot). La liste de référence, toujours à jour, se trouve dans l'app (`src/shared/modules.ts`).

**Présence** (10) : Activité (RPC), Faux jeux, Token Onliner †, Statistiques †, Présence †, Valeurs
dynamiques, Paroles, Voice Manager †, Guild Tag Changer †, Statut programmé †

**Automatisation** (16) : Farm de quêtes †, Badges †, Auto-Bump †, Planificateur †, AFK
auto-réponse †, Auto-accept amis †, Auto React †, GIF Forwarder †, Pseudo aléatoire †,
Auto-suppression †, Lecture auto des pings †, Réponse auto †, Réponse aux tickets †, Farm UwU †,
Participation aux giveaways †, Commandes programmées †

**Serveur & communauté** (11) : Greeter (vrai bot), Bot TTS (vrai bot), Server Studio,
Gestionnaire de serveurs † (selfbot), Accueil & anti-raid †, Emoji Copier †, Transfert de bans †,
Analyse de serveur †, Clone de serveur †, Ticket Manager (vrai bot), Gestion (hub Bots, vrais bots)

**Communication** (7) : Quick Messages, Embed Studio, Webhook Studio, Auto DM Closer †, Auto Message
Sender †, DM Logger †, Server Message Logger †

**Outils & données** (33) : Suivi de quêtes, Recherche DB, Checker de pseudos, Archive de messages,
Gestionnaire d'amis †, Sauvegarde, Transfert des GIF favoris †, Fake Pings †, Account Cleaner †, Bot
Checker †, Check VC †, Crypto TX Checker, Global User Search †, Get Profile †, Invite Lookup,
Internet Status Checker, Payment Info, Speedtest, Simulateur de frappe †, Nettoyage MP †, Balayage
vie privée †, Garde des sessions †, Infos Valorant, Redeem clés Steam †, Export de salon †,
Collecteur d'ID †, Bibliothèque de commandes †, Effaceur de messages †, Selfbot (hub) †, Bots (hub),
Lien téléphone, JSON Studio, Gestion des modules

**Alertes** (10) : Twitch Notif (vrai bot), Ghost Ping Logger †, Scam Detector †, Status Tracker †,
Profile Tracker †, Honeypot †, Suivi d'activité (utilisateur) †, Activité du serveur †, Journal des
réactions †, Centre de notifications

**Personnalisation** (2) : Profils, Theme Workshop

### 🔒 Sécurité & vie privée

**Où vivent les identifiants.** Tes tokens de compte sont stockés en local dans un coffre chiffré
(`%AppData%/Darling/data/vault.json`), chacun scellé par le trousseau de l'OS (`safeStorage` → DPAPI
sous Windows), écrit de façon atomique avec un `.bak` et des droits `0600`. Un blob DPAPI est lié à ta
session Windows : copié sur une autre machine ou vers un autre compte Windows, il est illisible. Les
cookies de session vivent dans une partition Electron chiffrée, par compte. Les tokens de vrais bots
utilisent un coffre **séparé** (`%AppData%/Darling/bots/vault.json`), et les modules de bots ne lisent
jamais le coffre selfbot.

**Ce qui ne fuite jamais.** Les tokens ne sont jamais écrits en clair, jamais renvoyés à l'interface
(sauf un « révéler » que tu déclenches toi-même), jamais envoyés par le lien téléphone (seuls des
états et des boutons y transitent, chiffrés de bout en bout), et ils sont retirés des journaux. Tout
tourne sur ta machine ; la seule chose qui en sort est la connexion Discord optionnelle de « Mon
profil », gérée par un backend externe situé hors de ce dépôt. Un module à token ne lit le token que
du compte qu'il fait tourner, et seulement pendant qu'il tourne.

**Les limites, honnêtement.** Un token doit être déchiffré dans le processus principal tant qu'un
compte est connecté, comme dans toute app qui l'utilise ; il reste dans ce processus, hors de portée
de l'interface et des autres appareils. Le DPAPI protège contre une autre machine ou un autre compte
Windows, pas contre un malware déjà lancé sous ta propre session, exactement comme Discord lui-même
ou ton navigateur. Les modules partagent un seul processus : la séparation entre eux est
architecturale (chacun ne lit que ce dont il a besoin), pas une sandbox OS.

**Extracteur d'import de token.** L'extracteur **« importer depuis Discord installé »** n'est
**volontairement pas** livré avec le code source : il se trouve dans `token-local-import.cjs` à la
racine du projet, est **ignoré par git**, et n'est chargé à l'exécution que s'il est présent. Le
garder hors du dépôt est la vraie protection contre le fait de distribuer du code de vol de token ;
l'obfuscation du code, non. Si le fichier est absent, le bouton « importer depuis Discord » est
simplement masqué.

### 🛠️ Développement

Nécessite Node.js ≥ 20 et npm.

```powershell
npm install
# si npm a sauté les scripts d'install, récupère le binaire Electron + esbuild :
node node_modules/electron/install.js
node node_modules/esbuild/install.js

npm run dev        # electron-vite en dev avec hot reload
npm run typecheck  # TypeScript strict (main / preload / shared + renderer)
npm run build      # typecheck + bundles de production dans out/
npm run dist       # build + installateur (Windows NSIS ; Linux AppImage/.deb/.pacman)
```

### 🏗️ Architecture

```
src/
  main/        processus principal Electron (fenêtre, IPC, réglages, coffre token,
               hub selfbot + hub bots, identité Discord)
  preload/     ponts isolés → window.api / window.identity / …
  shared/      code partagé main + renderer (registre de modules, réglages, i18n, IPC)
  renderer/    UI React (shell, pages, composants, styles)
mobile/        wrapper Capacitor pour la web app / PWA
site/          page vitrine + web app hébergée
build/         icône de l'app utilisée par l'installateur
resources/     ressources runtime (icône de fenêtre, exe stub des faux jeux)
```

Chaque outil est un **module** enregistré dans `src/shared/modules.ts` ; la barre latérale, le
tableau de bord et le routage sont générés à partir de cette liste. Les modules selfbot partagent
une connexion par compte via le hub selfbot ; les modules de vrais bots partagent le hub Bots. Chaque
module garde son propre namespace IPC et pont preload ; la suite possède la barre de titre, la barre
latérale, le thème, l'accent et la langue.

### 🙏 Crédits

Voix locale du Bot TTS : **Pocket TTS**, © Kyutai. Modèle sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), moteur sous MIT,
voix Estelle et Javert en CC0. Nombres écrits en toutes lettres par **verbalis** (Software Mansion, MIT).
Voix Jeanne, Lison, Odile, Robin, Gustave et Timothée : **Supertonic 3**, © 2026 Supertone Inc., [Open RAIL-M](licences/supertonic-3-OpenRAIL-M.txt)
(fichiers convertis et compressés par k2-fsa), exécuté par **ONNX Runtime** (Microsoft, MIT). Les voix sont générées par ordinateur.
Détails : [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

### 📄 Licence & avertissement

Code **visible mais pas open source** : le code est public pour que tu puisses le lire et l'auditer,
mais **tous droits réservés**. Tu peux le lire et l'utiliser pour un usage personnel non commercial ;
tu ne peux **pas** le copier, le modifier, le redistribuer, le revendre ni le réutiliser dans un autre
projet sans autorisation écrite. Le nom **« Darling »**, le logo et l'identité visuelle sont réservés.
Voir [`LICENSE`](LICENSE).

Projet personnel, fourni **tel quel**, sans aucune garantie. Non affilié à Discord Inc., ni approuvé
ou soutenu par eux. Tu es seul responsable de l'usage que tu en fais.
