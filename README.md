# Darling ♡

An all-in-one desktop app (Electron + React + TypeScript + Tailwind) that bundles sixteen
Discord tools behind **one unified, themeable shell** — a frameless window with a
sidebar, a custom title bar, a sober default theme and a toggleable **yandere** skin.

**🌐 Language / Langue — [English](#english) · [Français](#français)**

> **Independent project. Not affiliated with Discord Inc.**

---

## 📸 Aperçu / Screenshots

| Thème sobre · *sober theme* | Thème yandere ♡ |
|:--:|:--:|
| ![Dashboard — sober theme](docs/screenshots/dashboard-sober.png) | ![Dashboard — yandere theme](docs/screenshots/dashboard-yandere.png) |

<details>
<summary><b>Plus de captures · More screenshots</b></summary>

<br>

| | |
|:--:|:--:|
| **Badges** (profil live)<br>![Badges](docs/screenshots/badges-sober.png) | **Quest Farm**<br>![Quest Farm](docs/screenshots/questfarm-sober.png) |
| **Auto-Bump**<br>![Auto-Bump](docs/screenshots/autobump-sober.png) | **Suivi de quêtes · Tracker**<br>![Tracker](docs/screenshots/tracker-sober.png) |
| **Réglages · Settings**<br>![Settings](docs/screenshots/settings-sober.png) | **Réglages — yandere**<br>![Settings — yandere](docs/screenshots/settings-yandere.png) |
| **Badges — yandere**<br>![Badges — yandere](docs/screenshots/badges-yandere.png) | **Twitch Notif**<br>![Twitch Notif](docs/screenshots/twitch-sober.png) |
| **Greeter** (bot de bienvenue)<br>![Greeter](docs/screenshots/greeter-sober.png) | **Checker de pseudos**<br>![Username Checker](docs/screenshots/checker-sober.png) |
| **Token Onliner**<br>![Token Onliner](docs/screenshots/onliner-sober.png) | **Quick Messages**<br>![Quick Messages](docs/screenshots/quickmsg-sober.png) |
| **Embed Studio**<br>![Embed Studio](docs/screenshots/embed-sober.png) | **Workspaces / Profils**<br>![Workspaces](docs/screenshots/workspaces-sober.png) |
| **Theme Workshop**<br>![Theme Workshop](docs/screenshots/themes-sober.png) | **Archive de messages**<br>![Message Archive](docs/screenshots/archive-sober.png) |

</details>

---

## English

### ⚠️ Read first

Four of the modules (**Quest Farm**, **Badges**, **Auto-Bump**, **Token Onliner**) act on
your account with your **user token**. That is a *selfbot*, it is **against Discord's Terms
of Service**, and it can get your account **banned**. Use a secondary account, and use at
your own risk. The **Username Checker** does not use any account, but it hammers Discord's
registration endpoint (ToS-aggressive — your IP may get temporarily rate-limited).
Everything runs locally on your machine — no data is sent anywhere.

### ✨ Features

- **Unified shell** — frameless window, custom title bar, collapsible sidebar grouped by
  category (Presence / Organize / Automation), a home dashboard with module cards.
- **Two themes** — a sober default and a full **yandere** skin (tracking eyes, glitch text,
  cracks, blood drips, a knife cursor, whispers, heartbeat pulse). Six accent colors,
  compact mode and reduced-motion are respected.
- **Bilingual UI** — **English and French**, switchable in Settings; the language switch
  applies to the whole app, embedded modules included.
- **Encrypted token vault** — add / reveal / remove Discord tokens, encrypted with the OS
  key store (`safeStorage` → DPAPI on Windows). The blob is useless without your Windows
  session.
- **Automatic token capture** — connect without pasting a token: an ephemeral Discord login
  window (nothing is kept) **or** import from the installed Discord client. See
  [Token safety](#token-safety).

### 🧩 Modules (20 / 20)

| Module | What it does | Token? | Status |
|---|---|---|---|
| Quest Tracker | Track and plan Discord quests | no | ✅ ready |
| Activity (RPC) | Manage/simulate Rich Presence via your own app over local RPC | no | ✅ ready |
| Fake Games | Make Discord show you "playing" a game (launches a tiny stub exe) | no | ✅ ready |
| DB Search | Search a word across every file in a folder (local, recursive) | no | ✅ ready |
| Twitch Notif | Announce in your servers when a Twitch channel goes live (**real bot** + Twitch API, no ban risk) | no | ✅ ready |
| Greeter | Welcome bot — a **real Discord bot** greets every new member (random message, optional mention, auto-delete) | no | ✅ ready |
| Username Checker | Bulk-check Discord username availability via the register endpoint (no account used; ToS-aggressive) | no | ✅ ready |
| Quest Farm | Farm quest progress on your account | **yes** | ✅ ready |
| Badges | Spoof activity/"badge" progress (ported from Python) | **yes** | ✅ ready |
| Auto-Bump | Auto-run bump slash-commands on a schedule | **yes** | ✅ ready |
| Token Onliner | Log a batch of selfbot accounts in and keep them online with a randomised profile (name/bio/pronouns/avatar/activity) | **yes** | ✅ ready |
| Quick Messages | A local library of reusable message snippets — categories, search, one-click copy, JSON import/export | no | ✅ ready |
| Embed Studio | Build Discord embeds visually with a live preview; save templates, send via webhook | no | ✅ ready |
| Workspaces | Save and switch whole UI profiles (theme, accent, language, compact) in one click | no | ✅ ready |
| Theme Workshop | Create custom color themes with a live full-app preview; import / export | no | ✅ ready |
| Message Archive | Index and search your own Discord data export locally (by text, channel, date) | no | ✅ ready |
| Server Studio | Design & manage a guild — roles, channels, permissions, members (kick/ban/timeout), scheduled events, webhooks, emojis, welcome screen, onboarding, a permission audit and a portable JSON blueprint; one connection, **bot or selfbot** | **optional** | ✅ ready |
| Ticket Manager | Button-based support tickets run by a **real bot**: a click opens a private channel with the staff; close button archives it (gateway + REST, no ban risk) | no | ✅ ready |
| Notification Center | Unified activity feed across modules, with per-module filters and optional desktop alerts | no | ✅ ready |
| Module Manager | Show/hide and reorder the modules in the sidebar and dashboard | no | ✅ ready |

### 🔒 Token safety

The token-based modules read the token from the encrypted vault only for the current
session; it is never persisted in module state. The **"import from installed Discord"**
extractor is deliberately **not** shipped with the source: it lives in
`token-local-import.cjs` at the project root, is **git-ignored**, and is loaded at runtime
only if present. Keeping it out of the repository is the real safeguard against handing
token-grabber code to others — source obfuscation is not. If the file is absent, the
"import from Discord" button is simply hidden.

### 🛠️ Develop

Requires Node.js ≥ 20 and npm on Windows 10/11 x64.

```powershell
npm install
# if npm skipped install scripts, fetch the Electron binary + esbuild:
node node_modules/electron/install.js
node node_modules/esbuild/install.js

npm run dev        # electron-vite dev with hot reload
npm run typecheck  # strict TypeScript (main / preload / shared + renderer)
npm run build      # typecheck + production bundles in out/
npm run dist       # build + Windows x64 NSIS installer in dist/
```

### 🏗️ Architecture

```
src/
  main/        Electron main process (window, IPC, settings store, token vault)
  preload/     context-isolated bridges → window.api / window.dam / window.dqm / …
  shared/      code shared by main + renderer (module registry, settings, i18n, IPC)
  modules/     vendored modules (activity, tracker) — renderer + shared
  renderer/    React UI (shell, pages, components, styles)
build/         app icon (icon.ico / icon.png) used by the installer
resources/     runtime assets (window icon, fake-game stub exe)
```

Each tool is a **module** registered in `src/shared/modules.ts`; the sidebar, dashboard
and routing are generated from that list. Modules keep their own IPC namespace + preload
bridge; the suite owns the title bar, sidebar, theme, accent and language.

### 📄 License & disclaimer

Source-available, but **not open source**: the code is public so you can read and audit it,
yet **all rights are reserved**. You may read it and run it for personal, non-commercial use;
you may **not** copy, modify, redistribute, resell or reuse it in another project without written
permission. The **"Darling"** name, logo and branding are reserved. See [`LICENSE`](LICENSE).

Personal project, provided **as is**, with no warranty. Not affiliated with, endorsed by,
or connected to Discord Inc. You are solely responsible for how you use it.

---

## Français

### ⚠️ À lire d'abord

Quatre des modules (**Quest Farm**, **Badges**, **Auto-Bump**, **Token Onliner**) agissent
sur ton compte avec ton **token utilisateur**. C'est un *selfbot*, c'est **contraire aux
Conditions d'utilisation de Discord**, et ça peut faire **bannir** ton compte. Utilise un
compte secondaire, à tes risques et périls. Le **Checker de pseudos** n'utilise aucun compte,
mais il sollicite en boucle l'endpoint d'inscription de Discord (agressif vis-à-vis des CGU —
ton IP peut être temporairement limitée). Tout fonctionne **localement** sur ta machine —
aucune donnée n'est envoyée nulle part.

### ✨ Fonctionnalités

- **Interface unifiée** — fenêtre sans cadre, barre de titre personnalisée, barre latérale
  repliable groupée par catégorie (Présence / Organisation / Automatisation), un tableau de
  bord d'accueil avec des cartes de modules.
- **Deux thèmes** — un thème sobre par défaut et un vrai thème **yandere** (yeux qui suivent
  la souris, texte qui glitche, fissures, gouttes de sang, curseur en couteau, chuchotements,
  battement de cœur). Six couleurs d'accent, mode compact et mouvement réduit respectés.
- **Interface bilingue** — **français et anglais**, au choix dans les Paramètres ; le
  changement de langue s'applique à toute l'app, modules intégrés compris.
- **Coffre à tokens chiffré** — ajouter / révéler / supprimer des tokens Discord, chiffrés
  avec le trousseau de l'OS (`safeStorage` → DPAPI sous Windows). Le blob est inutilisable
  sans ta session Windows.
- **Capture automatique de token** — se connecter sans coller de token : une fenêtre de
  connexion Discord éphémère (rien n'est conservé) **ou** l'import depuis le client Discord
  installé. Voir [Sécurité du token](#sécurité-du-token).

### 🧩 Modules (20 / 20)

| Module | Rôle | Token ? | État |
|---|---|---|---|
| Quest Tracker | Suivre et planifier les quêtes Discord | non | ✅ prêt |
| Activity (RPC) | Gérer/simuler la Rich Presence via ta propre app en RPC local | non | ✅ prêt |
| Fake Games | Afficher que tu « joues » à un jeu (lance un petit exe stub) | non | ✅ prêt |
| Recherche DB | Chercher un mot dans tous les fichiers d'un dossier (local, récursif) | non | ✅ prêt |
| Twitch Notif | Prévient tes serveurs quand une chaîne Twitch passe en live (**vrai bot** + API Twitch, aucun risque de ban) | non | ✅ prêt |
| Greeter | Bot de bienvenue — un **vrai bot Discord** accueille chaque nouveau membre (message aléatoire, mention optionnelle, suppression auto) | non | ✅ prêt |
| Checker de pseudos | Tester en masse la dispo de pseudos Discord via l'endpoint d'inscription (aucun compte utilisé ; agressif CGU) | non | ✅ prêt |
| Quest Farm | Farmer la progression des quêtes sur ton compte | **oui** | ✅ prêt |
| Badges | Simuler la progression d'activité/« badges » (porté depuis Python) | **oui** | ✅ prêt |
| Auto-Bump | Lancer automatiquement les commandes bump selon un planning | **oui** | ✅ prêt |
| Token Onliner | Connecter un lot de comptes selfbot et les garder en ligne avec un profil tiré au hasard (nom/bio/pronoms/avatar/activité) | **oui** | ✅ prêt |
| Messages rapides | Une bibliothèque locale de messages réutilisables — catégories, recherche, copie en un clic, import/export JSON | non | ✅ prêt |
| Embed Studio | Construire des embeds Discord visuellement avec un aperçu en direct ; templates, envoi par webhook | non | ✅ prêt |
| Profils | Enregistrer et changer de profil d'interface complet (thème, accent, langue, compact) en un clic | non | ✅ prêt |
| Theme Workshop | Créer des thèmes de couleurs personnalisés avec aperçu live sur toute l'app ; import / export | non | ✅ prêt |
| Archive de messages | Indexer et chercher ton propre export de données Discord en local (texte, salon, date) | non | ✅ prêt |
| Server Studio | Concevoir & gérer un serveur — rôles, salons, permissions, membres (expulser/bannir/timeout), événements planifiés, webhooks, emojis, écran d'accueil, onboarding, un audit des permissions et un blueprint JSON portable ; une seule connexion, **bot ou selfbot** | **optionnel** | ✅ prêt |
| Ticket Manager | Tickets à bouton pilotés par un **vrai bot** : un clic ouvre un salon privé avec le staff ; le bouton de fermeture l'archive (gateway + REST, aucun risque de ban) | non | ✅ prêt |
| Centre de notifications | Flux d'activité unifié entre modules, avec filtres par module et alertes bureau optionnelles | non | ✅ prêt |
| Gestion des modules | Afficher/masquer et réordonner les modules de la barre latérale et du tableau de bord | non | ✅ prêt |

### 🔒 Sécurité du token

Les modules à token ne lisent le token depuis le coffre chiffré que pour la session en
cours ; il n'est jamais conservé dans l'état d'un module. L'extracteur **« importer depuis
Discord installé »** n'est **volontairement pas** livré avec le code source : il se trouve
dans `token-local-import.cjs` à la racine du projet, est **ignoré par git**, et n'est chargé
à l'exécution que s'il est présent. Le garder hors du dépôt est la vraie protection contre
le fait de distribuer du code de vol de token — l'obfuscation du code, non. Si le fichier est
absent, le bouton « importer depuis Discord » est simplement masqué.

### 🛠️ Développement

Nécessite Node.js ≥ 20 et npm sur Windows 10/11 x64.

```powershell
npm install
# si npm a sauté les scripts d'install, récupère le binaire Electron + esbuild :
node node_modules/electron/install.js
node node_modules/esbuild/install.js

npm run dev        # electron-vite en dev avec hot reload
npm run typecheck  # TypeScript strict (main / preload / shared + renderer)
npm run build      # typecheck + bundles de production dans out/
npm run dist       # build + installateur NSIS Windows x64 dans dist/
```

### 🏗️ Architecture

```
src/
  main/        processus principal Electron (fenêtre, IPC, stockage réglages, coffre token)
  preload/     ponts isolés → window.api / window.dam / window.dqm / …
  shared/      code partagé main + renderer (registre de modules, réglages, i18n, IPC)
  modules/     modules intégrés (activity, tracker) — renderer + shared
  renderer/    UI React (shell, pages, composants, styles)
build/         icône de l'app (icon.ico / icon.png) utilisée par l'installateur
resources/     ressources runtime (icône de fenêtre, exe stub des faux jeux)
```

Chaque outil est un **module** enregistré dans `src/shared/modules.ts` ; la barre latérale,
le tableau de bord et le routage sont générés à partir de cette liste. Les modules gardent
leur propre namespace IPC + pont preload ; la suite possède la barre de titre, la barre
latérale, le thème, l'accent et la langue.

### 📄 Licence & avertissement

Code **visible mais pas open source** : le code est public pour que tu puisses le lire et
l'auditer, mais **tous droits réservés**. Tu peux le lire et l'utiliser pour un usage personnel
non commercial ; tu ne peux **pas** le copier, le modifier, le redistribuer, le revendre ni le
réutiliser dans un autre projet sans autorisation écrite. Le nom **« Darling »**, le logo et
l'identité visuelle sont réservés. Voir [`LICENSE`](LICENSE).

Projet personnel, fourni **tel quel**, sans aucune garantie. Non affilié à Discord Inc., ni
approuvé ou soutenu par eux. Tu es seul responsable de l'usage que tu en fais.
