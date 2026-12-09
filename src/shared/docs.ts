// In-app documentation content, shown by the Documentation page.
// Bilingual (fr/en). Code blocks are language-agnostic (same text in both).
// Keep it practical: what people can do, and how to add their own module.

export type DocBlock =
  | { kind: 'p'; fr: string; en: string }
  | { kind: 'h'; fr: string; en: string }
  | { kind: 'list'; items: { fr: string; en: string }[] }
  | { kind: 'steps'; items: { fr: string; en: string }[] }
  | { kind: 'note'; tone: 'info' | 'ok' | 'warn' | 'danger'; fr: string; en: string }
  | { kind: 'code'; title?: string; code: string }
  | { kind: 'modules' } // rendered live from the module registry

export interface DocSection {
  id: string
  icon: string // lucide icon name (see ModuleIcon MAP)
  titleFr: string
  titleEn: string
  blocks: DocBlock[]
}

export const DOCS: DocSection[] = [
  {
    id: 'welcome',
    icon: 'Sparkles',
    titleFr: 'Bienvenue',
    titleEn: 'Welcome',
    blocks: [
      {
        kind: 'p',
        fr: "Darling regroupe tous tes outils Discord dans une seule fenêtre. Chaque outil est un « module » : tu le trouves dans la barre de gauche, rangé par catégorie (Présence, Automatisation, Serveur, Communication, Outils, Alertes, Personnalisation).",
        en: 'Darling bundles all your Discord tools into a single window. Each tool is a "module": you find it in the left bar, grouped by category (Presence, Automation, Server, Communication, Tools, Alerts, Customize).'
      },
      {
        kind: 'h',
        fr: 'Ce que tu peux faire',
        en: 'What you can do'
      },
      {
        kind: 'list',
        items: [
          { fr: 'Épingler tes modules favoris (⭐ au survol) pour les garder en haut.', en: 'Pin your favourite modules (⭐ on hover) to keep them at the top.' },
          { fr: 'Replier une catégorie en cliquant sur son titre.', en: 'Collapse a category by clicking its title.' },
          { fr: 'Ouvrir la palette de commandes avec Ctrl+K (changer de thème, de langue, ouvrir les journaux…).', en: 'Open the command palette with Ctrl+K (switch theme, language, open logs…).' },
          { fr: 'Changer de thème et de langue dans Réglages.', en: 'Change theme and language in Settings.' }
        ]
      },
      {
        kind: 'note',
        tone: 'info',
        fr: "Un badge « token » sur un module veut dire qu'il a besoin d'un token Discord (à ajouter dans le Coffre, voir plus bas).",
        en: 'A "token" badge on a module means it needs a Discord token (add it in the Vault, see below).'
      }
    ]
  },
  {
    id: 'modules',
    icon: 'LayoutGrid',
    titleFr: 'Les modules',
    titleEn: 'The modules',
    blocks: [
      {
        kind: 'p',
        fr: 'Voici tous les modules disponibles aujourd’hui, par catégorie. Clique sur un module dans la barre de gauche pour l’ouvrir.',
        en: 'Here are all the modules available today, by category. Click a module in the left bar to open it.'
      },
      { kind: 'modules' }
    ]
  },
  {
    id: 'vault',
    icon: 'KeyRound',
    titleFr: 'Coffre : tokens & cookies',
    titleEn: 'Vault: tokens & cookies',
    blocks: [
      {
        kind: 'p',
        fr: "Les modules marqués « token » ont besoin d'un token Discord. Tu l'ajoutes une seule fois dans le Coffre (Réglages → Coffre de tokens), et tous les modules l'utilisent. Les tokens sont chiffrés par Windows (DPAPI) et stockés en local — rien n'est envoyé sur Internet.",
        en: 'Modules marked "token" need a Discord token. You add it once in the Vault (Settings → Token vault), and every module uses it. Tokens are encrypted by Windows (DPAPI) and stored locally — nothing is sent online.'
      },
      {
        kind: 'steps',
        items: [
          { fr: 'Va dans Réglages → Coffre de tokens.', en: 'Go to Settings → Token vault.' },
          { fr: 'Clique « Ajouter un token », saisis un pseudo, le token, et (facultatif) tes cookies.', en: 'Click "Add a token", enter a username, the token, and (optional) your cookies.' },
          { fr: 'Le token est chiffré automatiquement. Tu peux le révéler (👁) ou le supprimer (🗑) à tout moment.', en: 'The token is encrypted automatically. You can reveal (👁) or delete (🗑) it any time.' }
        ]
      },
      {
        kind: 'h',
        fr: 'Pourquoi des cookies ?',
        en: 'Why cookies?'
      },
      {
        kind: 'p',
        fr: "Certains modules (ex. Farm de quêtes) ont besoin du cookie cf_clearance pour passer Cloudflare. Tu l'ajoutes par compte via le bouton 🍪. Le tutoriel « Comment récupérer mes cookies ? » (dans le Coffre) explique où les trouver sur Chrome/Edge (Application → Stockage) et Firefox.",
        en: 'Some modules (e.g. Quest Farm) need the cf_clearance cookie to get past Cloudflare. You add it per account via the 🍪 button. The "How to grab my cookies?" guide (in the Vault) shows where to find them on Chrome/Edge (Application → Storage) and Firefox.'
      },
      {
        kind: 'note',
        tone: 'warn',
        fr: 'Ne partage jamais ton token ni tes cookies : ils donnent un accès complet à ton compte Discord.',
        en: 'Never share your token or cookies: they give full access to your Discord account.'
      }
    ]
  },
  {
    id: 'updates',
    icon: 'RefreshCw',
    titleFr: 'Mises à jour & Nouveautés',
    titleEn: 'Updates & What’s new',
    blocks: [
      {
        kind: 'p',
        fr: "Darling se met à jour tout seul. Au lancement, toutes les 10 minutes et quand tu reviens sur l'app, il vérifie s'il existe une nouvelle version et la télécharge en arrière-plan (téléchargement différentiel : seules les parties changées sont récupérées).",
        en: 'Darling updates itself. On launch, every 10 minutes, and when you return to the app, it checks for a new version and downloads it in the background (differential download: only changed parts are fetched).'
      },
      {
        kind: 'list',
        items: [
          { fr: 'Une petite notification en haut à droite te prévient quand une mise à jour est prête.', en: 'A small top-right notification tells you when an update is ready.' },
          { fr: 'La fenêtre « Nouveautés » s’ouvre après chaque mise à jour et liste ce que la version apporte.', en: 'The "What’s new" window opens after each update and lists what the version brings.' },
          { fr: 'Dans Réglages → Diagnostic, la ligne « Mise à jour » montre le statut en direct, et « Voir les nouveautés » rouvre la liste.', en: 'In Settings → Diagnostics, the "Update" line shows live status, and "What’s new" reopens the list.' }
        ]
      }
    ]
  },
  {
    id: 'logs',
    icon: 'FileText',
    titleFr: 'Journaux & diagnostic',
    titleEn: 'Logs & diagnostics',
    blocks: [
      {
        kind: 'p',
        fr: "Si l'app plante ou bug, les journaux aident à trouver pourquoi. Ils sont dans Réglages → Diagnostic : clique « Ouvrir le dossier des journaux ».",
        en: 'If the app crashes or bugs, the logs help find why. They are in Settings → Diagnostics: click "Open logs folder".'
      },
      {
        kind: 'code',
        title: 'Emplacement',
        code: '%APPDATA%\\Darling\\logs\\\n├─ main.log          (tout : boot, crashes, erreurs)\n├─ questfarm.log     (un fichier par module)\n├─ greeter.log\n└─ ...'
      },
      {
        kind: 'note',
        tone: 'info',
        fr: "Pour signaler un bug à un pote qui développe : envoie-lui main.log (il contient le boot, les plantages et les erreurs), + le log du module concerné.",
        en: 'To report a bug to a dev friend: send them main.log (it has boot, crashes and errors), plus the log of the module involved.'
      }
    ]
  },
  {
    id: 'create-module',
    icon: 'Braces',
    titleFr: 'Créer son propre module',
    titleEn: 'Create your own module',
    blocks: [
      {
        kind: 'p',
        fr: "Chaque module = une entrée dans le registre + une icône + une route + une page + ses textes. Voici les 5 étapes pour ajouter un module « mon-module » avec sa carte dans la barre de gauche.",
        en: 'Each module = a registry entry + an icon + a route + a page + its text. Here are the 5 steps to add a "my-module" module with its card in the left bar.'
      },
      {
        kind: 'h',
        fr: '1. Déclare le module',
        en: '1. Declare the module'
      },
      {
        kind: 'p',
        fr: 'Dans src/shared/modules.ts, ajoute son id au type ModuleId, puis une entrée dans MODULES (sa carte : catégorie, icône, s’il a besoin d’un token…).',
        en: 'In src/shared/modules.ts, add its id to the ModuleId type, then an entry in MODULES (its card: group, icon, whether it needs a token…).'
      },
      {
        kind: 'code',
        title: 'src/shared/modules.ts',
        code: `// 1) ajoute l'id au type
export type ModuleId = /* … */ | 'mymodule'

// 2) ajoute sa carte dans MODULES
{
  id: 'mymodule',
  nameKey: 'mod.mymodule.name',
  descKey: 'mod.mymodule.desc',
  icon: 'Rocket',        // nom d'icône lucide (voir ModuleIcon)
  group: 'tools',        // presence | automation | server | comms | tools | alerts | customize
  needsToken: false,     // true => badge "token"
  origin: 'mon module',
  status: 'ready'
}`
      },
      {
        kind: 'h',
        fr: "2. Enregistre l'icône",
        en: '2. Register the icon'
      },
      {
        kind: 'p',
        fr: "Dans src/renderer/src/components/ModuleIcon.tsx : importe l'icône lucide, puis ajoute-la à l'objet MAP (aux deux endroits : l'import et la MAP).",
        en: 'In src/renderer/src/components/ModuleIcon.tsx: import the lucide icon, then add it to the MAP object (in both places: the import and the MAP).'
      },
      {
        kind: 'code',
        title: 'src/renderer/src/components/ModuleIcon.tsx',
        code: `import { /* … */ Rocket } from 'lucide-react'

const MAP = {
  /* … */
  Rocket
}`
      },
      {
        kind: 'h',
        fr: '3. Crée la page',
        en: '3. Create the page'
      },
      {
        kind: 'code',
        title: 'src/renderer/src/pages/MyModule.tsx',
        code: `import type { ReactNode } from 'react'
import { useApp } from '../lib/store'

export function MyModule(): ReactNode {
  const { t } = useApp()
  return (
    <div className="space-y-5">
      <h1 className="text-[22px] font-bold text-ink">{t('mod.mymodule.name')}</h1>
      <p className="text-muted">{t('mod.mymodule.desc')}</p>
      {/* ton UI ici */}
    </div>
  )
}`
      },
      {
        kind: 'h',
        fr: '4. Branche la route',
        en: '4. Wire the route'
      },
      {
        kind: 'p',
        fr: 'Dans src/renderer/src/components/Shell.tsx : importe ta page et ajoute un else-if pour la route.',
        en: 'In src/renderer/src/components/Shell.tsx: import your page and add an else-if for the route.'
      },
      {
        kind: 'code',
        title: 'src/renderer/src/components/Shell.tsx',
        code: `import { MyModule } from '../pages/MyModule'

// … dans le routage :
else if (route === 'mymodule') page = <MyModule />`
      },
      {
        kind: 'h',
        fr: '5. Ajoute les textes',
        en: '5. Add the text'
      },
      {
        kind: 'p',
        fr: 'Dans src/shared/i18n.ts, ajoute mod.mymodule.name et mod.mymodule.desc au moins dans les dictionnaires fr et en (ils servent de secours pour les autres langues).',
        en: 'In src/shared/i18n.ts, add mod.mymodule.name and mod.mymodule.desc at least to the fr and en dictionaries (they act as fallback for the other languages).'
      },
      {
        kind: 'code',
        title: 'src/shared/i18n.ts',
        code: `// dict fr
'mod.mymodule.name': 'Mon module',
'mod.mymodule.desc': 'Ce que fait mon module.',

// dict en
'mod.mymodule.name': 'My module',
'mod.mymodule.desc': 'What my module does.',`
      },
      {
        kind: 'note',
        tone: 'ok',
        fr: "C'est tout ! Ta carte apparaît dans la barre de gauche, dans sa catégorie. Vérifie avec « npm run typecheck », puis relance l'app (si tu as touché au main/preload, ferme et relance ; le renderer se recharge tout seul).",
        en: 'That’s it! Your card appears in the left bar, in its category. Check with "npm run typecheck", then relaunch the app (if you touched main/preload, close and relaunch; the renderer hot-reloads itself).'
      }
    ]
  }
]
