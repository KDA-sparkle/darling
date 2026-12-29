// Writes THIRD_PARTY_NOTICES.md: the licence texts and copyright notices of the
// Pocket TTS program shipped with the app, read from the sources of its libraries.
// Every input is pinned (release tag, crate checksums, commits), so it gives the
// same file again. Run after scripts/fetch-pocket-tts.mjs, on a change of release:
//   node scripts/pocket-tts-notices.mjs
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('..', import.meta.url))
const LOCK = 'https://raw.githubusercontent.com/kyutai-labs/pocket-tts/v4.0.2/rust/Cargo.lock'
const CRATES_IO = 'registry+https://github.com/rust-lang/crates.io-index'
// A Git dependency is read at the commit the lock file names.
const GIT = /^git\+https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\?[^#]*)?#([0-9a-f]{40})$/
// The one entry of the lock file that has no source: the program itself.
const PROGRAM = 'pocket-tts'
const SPDX = 'https://raw.githubusercontent.com/spdx/license-list-data/v3.25.0/text/'
const cache = join(tmpdir(), 'darling-crates')
mkdirSync(cache, { recursive: true })

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const clean = (text) => text.replace(/\r/g, '').replace(/^\uFEFF/, '').replace(/[ \t]+$/gm, '').trim()

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'darling-notices' }, signal: AbortSignal.timeout(60_000) })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt === 4) throw new Error(`${url}: ${e.message}`)
      await new Promise((r) => setTimeout(r, attempt * 1000))
    }
  }
}

/** [path, content] of the files of a tar archive. */
function* untar(data) {
  const str = (from, length) => data.toString('utf8', from, from + length).replace(/\0[\s\S]*$/, '')
  let longName = null
  for (let at = 0; at + 512 <= data.length; ) {
    const name = str(at, 100)
    if (!name) break
    const size = parseInt(str(at + 124, 12).trim() || '0', 8)
    const type = str(at + 156, 1)
    const body = data.subarray(at + 512, at + 512 + size)
    const prefix = str(at + 345, 155)
    at += 512 + Math.ceil(size / 512) * 512
    if (type === 'L') longName = body.toString('utf8').replace(/\0[\s\S]*$/, '')
    else if (type === 'x') longName = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1] ?? null
    else {
      if (type === '' || type === '0') yield [longName ?? (prefix ? `${prefix}/${name}` : name), body]
      longName = null
    }
  }
}

const NOTICE_FILE = /^(licen[cs]es?|copying|copyright|notice|unlicense|third[-_]?party)([-_.].*)?$/i
const CODE = /\.(rs|c|h|cpp|py|js|json|toml|sh)$/i
const field = (toml, key) => new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm').exec(toml)?.[1] ?? ''

async function crate({ name, version, checksum }) {
  const file = join(cache, `${name}-${version}.crate`)
  let data
  try {
    data = readFileSync(file)
  } catch {
    data = null
  }
  if (!data || sha256(data) !== checksum) {
    data = await get(`https://static.crates.io/crates/${name}/${name}-${version}.crate`)
    if (!data || sha256(data) !== checksum) throw new Error(`wrong checksum for ${name} ${version}`)
    writeFileSync(file, data)
  }
  const texts = []
  let toml = ''
  let vcs = null
  for (const [path, body] of untar(gunzipSync(data))) {
    const parts = path.split('/').slice(1)
    const base = parts.at(-1) ?? ''
    if (parts.length === 1 && base === 'Cargo.toml') toml = body.toString('utf8')
    else if (parts.length === 1 && base === '.cargo_vcs_info.json') vcs = JSON.parse(body.toString('utf8'))
    else if (NOTICE_FILE.test(base) && !CODE.test(base)) texts.push({ path: parts.join('/'), text: clean(body.toString('utf8')) })
  }
  const licence = field(toml, 'license') || 'see its licence file'
  const authors = [...(/^authors\s*=\s*\[([^\]]*)\]/m.exec(toml)?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1])
  const repository = field(toml, 'repository')
  let from = 'crate'

  // Nothing in the package: the files of its repository, at the commit it was published from.
  const github = /github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#]|$)/.exec(repository)
  if (!texts.length && github && vcs?.git?.sha1) {
    const folders = [...new Set([vcs.path_in_vcs ?? '', ''])]
    for (const folder of folders) {
      for (const base of ['LICENSE', 'LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-BSD', 'COPYING', 'NOTICE', 'license-mit', 'license-apache']) {
        const path = folder ? `${folder}/${base}` : base
        const found = await get(`https://raw.githubusercontent.com/${github[1]}/${github[2]}/${vcs.git.sha1}/${path}`)
        if (found) texts.push({ path, text: clean(found.toString('utf8')) })
      }
      if (texts.length) break
    }
    from = 'repository'
  }
  // Nothing published at all: the standard text, with the authors the package names.
  if (!texts.length) {
    const ids = licence.split(/\s+(?:OR|AND)\s+|\//).map((x) => x.replace(/[()]/g, '').trim())
    const id = ['MIT', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', 'Zlib', 'Apache-2.0', 'MPL-2.0'].find((x) => ids.includes(x)) ?? ids[0]
    const text = await get(`${SPDX}${id}.txt`)
    if (!text) throw new Error(`no licence text for ${name} ${version} (${licence})`)
    const holders = authors.length ? authors.join(', ') : `the ${name} developers (${repository || 'crates.io'})`
    texts.push({ path: id, text: `Copyright (c) ${holders}\n\n${clean(text.toString('utf8'))}` })
    from = 'standard'
  }
  return { name, version, licence, texts, from }
}

/** A library taken from a GitHub repository: the files of that commit. */
async function gitLibrary({ name, version, owner, repo, sha }) {
  const archive = await get(`https://codeload.github.com/${owner}/${repo}/tar.gz/${sha}`)
  if (!archive) throw new Error(`no archive for ${name} ${version}: ${owner}/${repo} ${sha}`)
  const files = new Map()
  for (const [path, body] of untar(gunzipSync(archive))) files.set(path.split('/').slice(1).join('/'), body.toString('utf8'))
  const manifest = [...files.keys()].find(
    (path) => /(^|\/)Cargo\.toml$/.test(path) && /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/m.exec(files.get(path))?.[1] === name
  )
  if (!manifest) throw new Error(`no package ${name} in ${owner}/${repo} ${sha}`)
  const folder = manifest.slice(0, -'Cargo.toml'.length)
  // A field may be inherited from the workspace, at the root.
  const toml = `${files.get(manifest)}\n${files.get('Cargo.toml') ?? ''}`
  const licence = field(toml, 'license')
  const texts = [...files.keys()]
    .filter((path) => [folder, ''].includes(path.slice(0, path.lastIndexOf('/') + 1)))
    .filter((path) => NOTICE_FILE.test(path.slice(folder.length)) || NOTICE_FILE.test(path))
    .sort()
    .map((path) => ({ path, text: clean(files.get(path)) }))
    .filter((t) => t.text)
  if (!licence || !texts.length) throw new Error(`no licence for ${name} ${version} in ${owner}/${repo} ${sha}`)
  const origin = { url: `https://github.com/${owner}/${repo}/tree/${sha}`, repository: field(toml, 'repository') }
  return { name, version, licence, texts, from: 'git', origin }
}

/** Supertonic: the inference code adapted in supertonic-worker.cjs, and ONNX Runtime shipped with the app. */
const remote = async (url) => {
  const data = await get(url)
  if (!data) throw new Error(`missing: ${url}`)
  return clean(data.toString('utf8'))
}
const supertonicMit = await remote('https://raw.githubusercontent.com/supertone-oss-archive/supertonic/1e9799e964ea4c0dad7cde993b65c3c813a7b373/LICENSE')
const ORT = 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/'
const ortLicence = await remote(ORT + 'LICENSE')
const ortNotices = await remote(ORT + 'ThirdPartyNotices.txt')

const lock = await get(LOCK)
const packages = lock
  .toString('utf8')
  .split('[[package]]')
  .flatMap((block) => {
    const [name, version, source, checksum] = ['name', 'version', 'source', 'checksum'].map((k) => field(block, k))
    if (!name) return []
    if (source === CRATES_IO) return [{ name, version, checksum }]
    const git = GIT.exec(source)
    if (git) return [{ name, version, owner: git[1], repo: git[2], sha: git[3] }]
    // Anything left out would be missing from the notices without a word.
    if (!source && name === PROGRAM) return []
    throw new Error(`unknown source for ${name} ${version}: ${source || 'none'}`)
  })

const crates = []
let next = 0
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < packages.length) {
      const entry = packages[next++]
      crates.push(await (entry.sha ? gitLibrary(entry) : crate(entry)))
    }
  })
)
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
crates.sort((a, b) => order(a.name, b.name) || order(a.version, b.version))

/** Identical texts are written once, under every library that carries them. */
const texts = new Map()
for (const c of crates) {
  for (const { text } of c.texts) {
    const users = texts.get(text) ?? []
    if (!users.includes(`${c.name} ${c.version}`)) users.push(`${c.name} ${c.version}`)
    texts.set(text, users)
  }
}
const fence = (text) => `~~~~~~text\n${text}\n~~~~~~`
const own = (path) => clean(readFileSync(join(root, path), 'utf8'))
const mpl = crates.filter((c) => c.licence.includes('MPL'))
const page = (c) => c.origin?.url ?? `https://crates.io/crates/${c.name}/${c.version}`
const fromGit = crates.filter((c) => c.origin)

writeFileSync(
  join(root, 'THIRD_PARTY_NOTICES.md'),
  `# Third-party notices / Licences tierces

Local voices of the TTS Bot. Voix locales du Bot TTS.
Written by scripts/pocket-tts-notices.mjs; do not edit by hand.

## Pocket TTS — program shipped with Darling

© Kyutai, MIT. Official release v4.0.2 (program version 4.0.1), unmodified:
https://github.com/kyutai-labs/pocket-tts

${fence(own('resources/pocket-tts/win/LICENSE'))}

## Pocket TTS French model — downloaded only when the user asks

“Pocket TTS” © Kyutai, licensed under CC BY 4.0, used unmodified.
Model: https://huggingface.co/kyutai/pocket-tts-without-voice-cloning
Licence: https://creativecommons.org/licenses/by/4.0/

The model card forbids impersonating someone without consent, misleading
content and harassment.

## Voices

Estelle (a Kyutai recording) and Javert (a voice donation), both CC0:
https://huggingface.co/kyutai/tts-voices

## verbalis 0.2.2 — numbers written out in words

${fence(own('node_modules/verbalis/LICENSE'))}

## Supertonic 3 voice model — downloaded only when the user asks and accepts the licence

Supertonic 3, © 2026 Supertone Inc., BigScience Open RAIL-M licence (18 August 2022).
Model: https://huggingface.co/supertone-oss-archive/supertonic-3
The files Darling downloads are modified: vector_estimator and vocoder are compressed
to int8, and the voices and the character index converted, by k2-fsa (sherpa-onnx).
Les fichiers téléchargés ont été modifiés (compression int8 et conversion) par k2-fsa.
https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11
The use-based restrictions of Attachment A apply to every user of these voices.

${fence(own('licences/supertonic-3-OpenRAIL-M.txt'))}

## Supertonic inference code, adapted in supertonic-worker.cjs

${fence(supertonicMit)}

## ONNX Runtime 1.31.1 — shipped with Darling (onnxruntime-node, onnxruntime-common)

${fence(ortLicence)}

### Third-party notices of ONNX Runtime

${fence(ortNotices)}

## Rust libraries inside the Pocket TTS program

Every library of the release's Cargo.lock (${crates.length}), some used only to build it
or on other systems. The Rust standard library, also inside the program, is
© The Rust Project Contributors, MIT or Apache-2.0 (https://github.com/rust-lang/rust).

### Libraries taken from a Git repository

Not published on crates.io, read at the commit the program was built from.

${fromGit
  .map((c) => `- ${c.name} ${c.version} (${c.licence}) — ${c.origin.url}${c.origin.repository ? ` (repository it names: ${c.origin.repository})` : ''}`)
  .join('\n')}

### Mozilla Public License 2.0

These ${mpl.length} libraries are under the MPL 2.0 (https://www.mozilla.org/MPL/2.0/).
Their source code is available at the addresses below.

${mpl.map((c) => `- ${c.name} ${c.version} (${c.licence}) — ${page(c)}`).join('\n')}

### List

| Library | Version | Licence |
|---|---|---|
${crates.map((c) => `| ${c.name} | ${c.version} | ${c.licence} |`).join('\n')}

### Licence texts and copyright notices

${[...texts]
  .sort((a, b) => order(a[1][0], b[1][0]) || order(a[0], b[0]))
  .map(([text, users]) => `#### ${users.join(', ')}\n\n${fence(text)}`)
  .join('\n\n')}
`
)
const count = (from) => crates.filter((c) => c.from === from)
console.log(
  `${crates.length} libraries, ${texts.size} texts; from repository: ${count('repository').length}; standard text: ${count('standard').map((c) => c.name).join(', ') || 'none'}`
)
