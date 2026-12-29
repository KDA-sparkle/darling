// Fails when the code writes in userData a file the backup list does not know:
// add it to src/main/modules/backup/manifest.ts, or to LEFT_OUT with the reason.
// A false positive is skipped by writing, on its line or the one above:
//   backup-ignore: <why this is not a file the app writes>
import { build } from 'esbuild'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// not import.meta.dirname: it needs Node 20.11
const here = fileURLToPath(new URL('.', import.meta.url))

const root = process.argv[2] ?? process.cwd()

const LEFT_OUT = new Set([
  'fakegames/games', // generated stub programs
  'fakegames/stub.cfg', // rewritten at each launch
  'ttsbot/voices', // downloaded voice files, fetched again on demand
  'activity', // the folder itself; its files are listed
  'tracker', // same
  'profile.json', // the last linked Discord profile of this install: never exported or restored
  'data/revoked.json' // fingerprints of tokens Discord refused: restoring an old copy must not roll it back
])

const { outputFiles } = await build({
  entryPoints: [join(here, '../src/main/modules/backup/manifest.ts')],
  bundle: true,
  format: 'esm',
  write: false,
  logLevel: 'error'
})
const { isBackupFile, FOLDERS } = await import('data:text/javascript,' + encodeURIComponent(outputFiles[0].text))

const sources = []
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name !== 'backup') walk(path)
    } else if (/\.(ts|js)$/.test(e.name) && !e.name.endsWith('.d.ts')) sources.push(path)
  }
}
walk(join(root, 'src/main'))

const missing = new Set()

/** The source without the lines a written reason sets aside. */
const scanned = (file) => {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const skip = new Set()
  lines.forEach((line, i) => {
    const at = line.match(/\/\/\s*backup-ignore\b:?(.*)$/)
    if (!at) return
    if (at[1].trim().length < 10) missing.add(`backup-ignore sans raison  (${relative(root, file)}:${i + 1})`)
    else skip.add(i).add(line.trim().startsWith('//') ? i + 1 : i)
  })
  return lines.filter((_, i) => !skip.has(i)).join('\n')
}
let found = 0
const need = (rel, file) => {
  if (LEFT_OUT.has(rel)) return
  found++
  // a folder is fine when the list has it; its files are checked where they are named
  const known = rel.split('/').pop().includes('.') ? isBackupFile(rel) : FOLDERS.includes(rel.split('/')[0])
  if (!known) missing.add(`${rel}  (${relative(root, file)})`)
}
const strings = (list) => [...list.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2])

for (const file of sources) {
  const code = scanned(file)
  // module: 'x' of a per-account store
  for (const m of code.matchAll(/\bmodule:\s*['"]([\w-]+)['"]/g))
    if (code.includes('createPerAccountStore')) need(`${m[1]}/config.json`, file)
  // join(app.getPath('userData'), ...) and join(userData, ...), with the names kept in constants
  const dirs = new Map()
  for (const m of code.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:path\.)?join\(\s*(?:app\.getPath\(['"]userData['"]\)|userData)\s*((?:,\s*['"][^'"]+['"]\s*)+)\)/g))
    dirs.set(m[1], strings(m[2]).join('/'))
  for (const m of code.matchAll(/(?:path\.)?join\(\s*(?:app\.getPath\(['"]userData['"]\)|userData)\s*((?:,\s*['"][^'"]+['"]\s*)+)\)/g))
    need(strings(m[1]).join('/'), file)
  for (const m of code.matchAll(/(?:path\.)?join\(\s*(\w+)\s*,\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g))
    if (dirs.has(m[1])) need(`${dirs.get(m[1])}/${strings(m[2]).join('/')}`, file)
}
// the embedded activity module names its files through a helper
for (const m of readFileSync(join(root, 'src/main/modules/activity/services/appState.ts'), 'utf8').matchAll(/file:\s*"([\w.-]+)"/g))
  need(`activity/${m[1]}`, 'activity/services/appState.ts')

if (missing.size || found < 40) {
  console.error(`Sauvegarde : ${missing.size} chemin(s) hors de la liste (${found} vérifiés)\n  ${[...missing].join('\n  ')}`)
  process.exit(1)
}
console.log(`Sauvegarde : ${found} chemins écrits par l'app, tous couverts.`)
