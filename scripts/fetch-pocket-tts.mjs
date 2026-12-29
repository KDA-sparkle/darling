// Puts the Pocket TTS program (Kyutai, MIT) in resources/pocket-tts/<win|linux>/
// before packaging: the official release archive, checked by SHA-256. Not in git.
// Usage: node scripts/fetch-pocket-tts.mjs [win|linux]  (default: this system)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.2/'
// The v2 builds also run on processors without AVX2.
const TARGETS = {
  win: {
    archive: 'pocket-tts-4.0.1-x86_64-pc-windows-msvc-v2.zip',
    sum: '90d8edeeac6a8e9855045f43c10a9f46b980d687b8931c09062b287f2aeb97f7',
    exe: 'pocket-tts.exe',
    exeSum: '76f7ce5a9721bcabb9301f72df861e25afc1aadf40cb205cbe123082350279e3'
  },
  linux: {
    archive: 'pocket-tts-4.0.1-x86_64-unknown-linux-gnu-v2.tar.gz',
    sum: '825da96074cbf78d6e387c6be4987531358ab31374cf8fe0c9dc89a2115f58ad',
    exe: 'pocket-tts',
    exeSum: 'fff0c56a43a15a8eeb80aed05007944969be43fd717f76408aac4630836a3835'
  }
}

const name = process.argv[2] ?? (process.platform === 'win32' ? 'win' : 'linux')
const target = TARGETS[name]
if (!target) throw new Error(`unknown target: ${name}`)

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const dir = join(fileURLToPath(new URL('..', import.meta.url)), 'resources', 'pocket-tts', name)
const exe = join(dir, target.exe)

if (existsSync(exe) && sha256(readFileSync(exe)) === target.exeSum) {
  console.log(`pocket-tts (${name}) already there`)
} else {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const res = await fetch(BASE + target.archive, { signal: AbortSignal.timeout(300_000) })
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha256(data) !== target.sum) throw new Error(`wrong SHA-256 for ${target.archive}`)
  writeFileSync(join(dir, target.archive), data)
  // Windows' own tar reads zip; a GNU tar found first on the PATH would not.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  execFileSync(tar, ['-xf', target.archive, '--strip-components=1'], { cwd: dir, stdio: 'inherit' })
  rmSync(join(dir, target.archive))
  if (sha256(readFileSync(exe)) !== target.exeSum) throw new Error(`wrong SHA-256 for ${target.exe}`)
  console.log(`pocket-tts (${name}) ready`)
}
chmodSync(exe, 0o755)
