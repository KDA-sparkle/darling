// Publie une release Darling en une commande.
//
//   npm run release            → publie la version actuelle de package.json
//   npm run release -- patch   → bump patch (x.y.Z), commit, puis publie
//   npm run release -- minor   → bump minor (x.Y.0), commit, puis publie
//   npm run release -- major   → bump major (X.0.0), commit, puis publie
//
// Étapes : vérifie le dépôt, (bump), pousse, build l'installeur, crée la
// release GitHub avec l'exe + le .blockmap + latest.yml (indispensables à
// l'auto-update différentiel). Nécessite `gh` authentifié.

import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const C = { cyan: '\x1b[36m', red: '\x1b[31m', green: '\x1b[32m', dim: '\x1b[2m', reset: '\x1b[0m' }
const log = (m) => console.log(`${C.cyan}› ${m}${C.reset}`)
const die = (m) => {
  console.error(`${C.red}✗ ${m}${C.reset}`)
  process.exit(1)
}
const run = (cmd) => {
  log(cmd)
  execSync(cmd, { stdio: 'inherit' })
}
const cap = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim()
const readVersion = () => JSON.parse(readFileSync('package.json', 'utf8')).version

// 0. gh dispo + authentifié
try {
  execSync('gh auth status', { stdio: 'ignore' })
} catch {
  die("GitHub CLI non authentifié. Lance `gh auth login` d'abord.")
}

// 1. working tree propre (sinon on ne sait pas ce qu'on publie)
const dirty = cap('git status --porcelain')
if (dirty) die(`Dépôt non propre — commit ou stash d'abord :\n${dirty}`)

// 2. bump optionnel
const bump = process.argv[2]
if (bump) {
  if (!['patch', 'minor', 'major'].includes(bump)) die(`Argument invalide « ${bump} » (patch|minor|major).`)
  run(`npm version ${bump} --no-git-tag-version`)
  const v = readVersion()
  run('git add package.json package-lock.json')
  run(`git commit -m "chore: bump ${v}"`)
}

const version = readVersion()
const tag = `v${version}`

// 3. le tag / la release ne doivent pas déjà exister
if (cap('git tag -l').split(/\r?\n/).includes(tag))
  die(`Le tag ${tag} existe déjà. Bumpe la version : npm run release -- patch`)
try {
  execSync(`gh release view ${tag}`, { stdio: 'ignore' })
  die(`La release ${tag} existe déjà sur GitHub.`)
} catch {
  /* pas de release existante → on continue */
}

// 4. pousse le commit courant (electron-updater lit le dépôt public)
run('git push')

// 5. build de l'installeur
run('npm run dist')

const exe = `dist/Darling-Setup-${version}-x64.exe`
for (const f of [exe, `${exe}.blockmap`, 'dist/latest.yml']) {
  if (!existsSync(f)) die(`Fichier manquant après le build : ${f}`)
}

// 6. notes de release (via fichier pour éviter les soucis de guillemets/accents)
const notesPath = 'dist/.release-notes.txt'
writeFileSync(
  notesPath,
  `Darling ${tag}\n\n` +
    `Mise à jour automatique depuis la version précédente : l'app télécharge ` +
    `seulement les morceaux modifiés et propose de redémarrer pour installer.\n\n` +
    `Première install : lance l'installeur ci-dessous.\n` +
    `En cas de bug : Réglages → Diagnostic & journaux → « Ouvrir le dossier des ` +
    `journaux », puis envoie le fichier main.log.\n`,
  'utf8'
)

// 7. crée la release GitHub avec les 3 fichiers
run(
  `gh release create ${tag} "${exe}" "${exe}.blockmap" "dist/latest.yml" ` +
    `--title "Darling ${tag}" --notes-file "${notesPath}"`
)

console.log(`${C.green}✓ Release ${tag} publiée.${C.reset}`)
console.log(`${C.dim}  https://github.com/KDA-sparkle/darling/releases/tag/${tag}${C.reset}`)
