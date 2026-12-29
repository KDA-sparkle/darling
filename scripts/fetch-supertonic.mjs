// Puts the Supertonic engine in resources/supertonic/<win|linux>/ before packaging:
// ONNX Runtime (Microsoft, MIT) from its npm archives, checked by SHA-256, and the
// program that uses it (scripts/supertonic-worker.cjs). The voice files are not
// here: the app downloads them when the user asks. Not in git.
// Usage: node scripts/fetch-supertonic.mjs [win|linux]  (default: this system)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '1.31.1'
const PACKAGES = {
  'onnxruntime-node': 'd7a3de2b1bba92614abc74af909cc0ba4f4dd5347735418794edeb58cfef2d22',
  'onnxruntime-common': '967acac0c2a22122461e526aeda07305da7289d94f276920d8a6919483f07bfc'
}
/** What is kept of the native folder: the processor engine only (no DirectML, no GPU providers). */
const NATIVE = {
  win: { platform: 'win32', files: ['onnxruntime.dll', 'onnxruntime_binding.node'] },
  linux: { platform: 'linux', files: ['libonnxruntime.so.1', 'onnxruntime_binding.node'] }
}

const name = process.argv[2] ?? (process.platform === 'win32' ? 'win' : 'linux')
const target = NATIVE[name]
if (!target) throw new Error(`unknown target: ${name}`)

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = join(root, 'resources', 'supertonic', name)
rmSync(dir, { recursive: true, force: true })
const work = join(dir, 'work')
mkdirSync(work, { recursive: true })
// Windows' own tar; a GNU tar found first on the PATH would read "C:" as a host.
const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'

for (const [pkg, sum] of Object.entries(PACKAGES)) {
  const res = await fetch(`https://registry.npmjs.org/${pkg}/-/${pkg}-${VERSION}.tgz`, { signal: AbortSignal.timeout(300_000) })
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== sum) throw new Error(`wrong SHA-256 for ${pkg}`)
  writeFileSync(join(work, `${pkg}.tgz`), data)
  mkdirSync(join(work, pkg))
  execFileSync(tar, ['-xzf', `${pkg}.tgz`, '-C', pkg, '--strip-components=1'], { cwd: work, stdio: 'inherit' })
  const out = join(dir, 'node_modules', pkg)
  mkdirSync(out, { recursive: true })
  copyFileSync(join(work, pkg, 'package.json'), join(out, 'package.json'))
  cpSync(join(work, pkg, 'dist'), join(out, 'dist'), { recursive: true, filter: (from) => !from.endsWith('.map') })
}
const native = join('bin', 'napi-v6', target.platform, 'x64')
const out = join(dir, 'node_modules', 'onnxruntime-node', native)
mkdirSync(out, { recursive: true })
for (const file of target.files) copyFileSync(join(work, 'onnxruntime-node', native, file), join(out, file))
rmSync(work, { recursive: true, force: true })
copyFileSync(join(root, 'scripts', 'supertonic-worker.cjs'), join(dir, 'supertonic-worker.cjs'))
console.log(`supertonic (${name}) ready`)
