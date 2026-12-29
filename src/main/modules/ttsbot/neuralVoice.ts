// A voice engine that runs on this computer as its own process: its files are
// downloaded when the user asks, checked before any use, and it never runs twice
// at once. Free of Electron.
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, type Hash } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import { mkdir, open, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TtsLocalError, TtsLocalFailure, TtsLocalState } from '../../../shared/ttsLocal'
import type { TtsVoice } from '../../../shared/ttsbot'
import { decodeWav, type Pcm } from './audio'

export interface LocalFile {
  name: string
  url: string
  size: number
  sha256: string
}

/** What an engine needs to be downloaded and run. `path` gives the place of one of its files. */
export interface LocalEngineSpec {
  id: string
  dir: string
  /** Name of the program shipped with the app, without extension. */
  binary: string
  files: LocalFile[]
  voices: { id: string; label: string; lang: string; file: string }[]
  env: Record<string, string>
  config: { name: string; text: (path: (name: string) => string) => string }
  /** It reads the text on stdin and writes a WAV on stdout. */
  args: (path: (name: string) => string, voiceFile: string) => string[]
  prepare: (text: string) => Promise<string>
  repair: (wav: Buffer) => Buffer
}

export interface LocalEngineDeps {
  /** Folder of all downloaded voices. */
  root: string
  /** The program, or null where it cannot run. */
  binary: string | null
  fetch: typeof fetch
  changed: () => void
  log: (level: 'info' | 'warn', text: string) => void
  freeBytes?: (dir: string) => Promise<number>
  timeoutMs?: (chars: number) => number
  stallMs?: number
}

export class LocalVoiceError extends Error {
  constructor(readonly code: TtsLocalFailure) {
    super(code)
  }
}

const MAX_OUTPUT = 40_000_000
const DISK_MARGIN = 100_000_000
const PAUSE_MS = 60_000

const sizeOf = (path: string): number => {
  try {
    return statSync(path).size
  } catch {
    return -1
  }
}

const hashFile = async (path: string, hash: Hash = createHash('sha256')): Promise<Hash> => {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash
}

class DownloadError extends Error {
  constructor(readonly code: TtsLocalError) {
    super(code)
  }
}

export function createLocalEngine(spec: LocalEngineSpec, deps: LocalEngineDeps) {
  const dir = join(deps.root, spec.dir)
  const path = (name: string): string => join(dir, name)
  const total = spec.files.reduce((n, f) => n + f.size, 0)
  const stall = deps.stallMs ?? 30_000
  const timeoutOf = deps.timeoutMs ?? ((chars: number) => 10_000 + chars * 40)

  let job: Promise<void> | null = null
  let abort: AbortController | null = null
  let received = 0
  let error: TtsLocalError | null = null
  let told = 0
  let child: ChildProcess | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let disposed = false
  let failures = 0
  let pausedUntil = 0
  let pausedFor: TtsLocalFailure = 'local-failed'
  /** Files already checked, as `name:size:mtime`: hashed once, not at every message. */
  const checked = new Set<string>()

  const stamp = (f: LocalFile): string => {
    const s = statSync(path(f.name))
    return `${f.name}:${s.size}:${s.mtimeMs}`
  }
  const installed = (): boolean => spec.files.every((f) => sizeOf(path(f.name)) === f.size)
  const onDisk = (): number =>
    spec.files.reduce((n, f) => n + Math.max(0, sizeOf(path(f.name)), sizeOf(path(`${f.name}.partial`))), 0)

  const state = (): TtsLocalState => {
    const have = job ? received : onDisk()
    return {
      id: spec.id,
      supported: deps.binary !== null,
      status: job ? 'downloading' : installed() ? 'installed' : have > 0 ? 'partial' : 'absent',
      received: have,
      total,
      error,
      voices: spec.voices.map(({ id, label }) => ({ id, label }))
    }
  }

  const progress = (): void => {
    if (Date.now() - told < 250) return
    told = Date.now()
    deps.changed()
  }

  /** One file into `.partial`, resumed when the server allows it, renamed once its sum is right. */
  const fetchFile = async (f: LocalFile, signal: AbortSignal, before: number): Promise<void> => {
    const final = path(f.name)
    const partial = `${final}.partial`
    if (sizeOf(final) === f.size && (await hashFile(final)).digest('hex') === f.sha256) return
    await rm(final, { force: true })
    let from = sizeOf(partial)
    if (from >= f.size) {
      await rm(partial, { force: true })
      from = -1
    }
    from = Math.max(0, from)
    let hash = from ? await hashFile(partial) : createHash('sha256')

    const cut = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const alive = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => cut.abort(), stall)
    }
    try {
      alive()
      const res = await deps.fetch(f.url, {
        headers: from ? { Range: `bytes=${from}-` } : {},
        signal: AbortSignal.any([signal, cut.signal])
      })
      const resumed = from > 0 && res.status === 206 && (res.headers.get('content-range') ?? '').startsWith(`bytes ${from}-`)
      if (!res.body || (!resumed && res.status !== 200)) {
        await res.body?.cancel()
        if (res.status === 416) await rm(partial, { force: true })
        throw new DownloadError('network')
      }
      if (!resumed) {
        from = 0
        hash = createHash('sha256')
      }
      let got = from
      received = before + got
      const file = await open(partial, resumed ? 'a' : 'w')
      try {
        const reader = res.body.getReader()
        for (;;) {
          alive()
          const { done, value } = await reader.read()
          if (done) break
          got += value.length
          if (got > f.size) {
            await reader.cancel()
            throw new DownloadError('hash')
          }
          hash.update(value)
          await file.writeFile(value)
          received = before + got
          progress()
        }
      } finally {
        await file.close()
      }
      if (got < f.size) throw new DownloadError('network')
      if (hash.digest('hex') !== f.sha256) throw new DownloadError('hash')
      await rename(partial, final)
    } catch (e) {
      if (e instanceof DownloadError && e.code === 'hash') await rm(partial, { force: true })
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  const fetchAll = async (signal: AbortSignal): Promise<void> => {
    await mkdir(dir, { recursive: true })
    const free = deps.freeBytes
      ? await deps.freeBytes(dir)
      : await statfs(dir).then((s) => s.bavail * s.bsize, () => Number.MAX_SAFE_INTEGER)
    if (free < total - onDisk() + DISK_MARGIN) throw new DownloadError('disk')
    let before = 0
    for (const f of spec.files) {
      signal.throwIfAborted()
      received = before
      await fetchFile(f, signal, before)
      checked.add(stamp(f))
      before += f.size
      received = before
    }
  }

  /** Never rejects: the outcome is in `state()`. */
  const download = (): Promise<void> => {
    if (job || disposed || deps.binary === null) return job ?? Promise.resolve()
    error = null
    received = onDisk()
    const ctl = (abort = new AbortController())
    job = fetchAll(ctl.signal)
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return
        const code = (e as NodeJS.ErrnoException).code
        error = e instanceof DownloadError ? e.code : code === 'ENOSPC' || code === 'EDQUOT' ? 'disk' : typeof code === 'string' ? 'unknown' : 'network'
        deps.log('warn', `téléchargement de la voix interrompu : ${error}`)
      })
      .finally(() => {
        job = null
        abort = null
        deps.changed()
      })
    deps.changed()
    return job
  }

  const erase = async (): Promise<void> => {
    checked.clear()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {
      error = 'unknown'
    })
  }

  const stop = async (): Promise<void> => {
    abort?.abort()
    await job
  }

  /** Stops a download and throws away what it had fetched. */
  const cancel = async (): Promise<void> => {
    if (!job && installed()) return
    await stop()
    error = null
    await erase()
    deps.changed()
  }

  const remove = async (): Promise<void> => {
    await stop()
    child?.kill('SIGKILL')
    error = null
    // After the message being read, so that no file is still open.
    await (queue = queue.then(erase))
    deps.changed()
  }

  const verified = async (): Promise<boolean> => {
    for (const f of spec.files) {
      const mark = stamp(f)
      if (checked.has(mark)) continue
      if ((await hashFile(path(f.name))).digest('hex') !== f.sha256) {
        await rm(path(f.name), { force: true })
        error = 'hash'
        deps.log('warn', 'fichier de voix abîmé : supprimé')
        deps.changed()
        return false
      }
      checked.add(mark)
    }
    return true
  }

  const run = (binary: string, voiceFile: string, text: string): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      const proc = (child = spawn(binary, spec.args(path, voiceFile), {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
        env: { ...process.env, ...spec.env }
      }))
      const chunks: Buffer[] = []
      let size = 0
      let late = false
      const timer = setTimeout(() => {
        late = true
        proc.kill('SIGKILL')
      }, timeoutOf(text.length))
      const end = (failure: TtsLocalFailure | null): void => {
        clearTimeout(timer)
        if (child === proc) child = null
        if (failure) reject(new LocalVoiceError(failure))
        else resolve(Buffer.concat(chunks))
      }
      proc.stdout!.on('data', (c: Buffer) => {
        size += c.length
        if (size > MAX_OUTPUT) proc.kill('SIGKILL')
        else chunks.push(c)
      })
      proc.on('error', () => end('local-failed'))
      proc.on('close', (code, signal) => {
        if (code !== 0) deps.log('warn', `voix locale arrêtée (${late ? 'délai dépassé' : (signal ?? code)})`)
        end(late ? 'local-slow' : code === 0 ? null : 'local-failed')
      })
      proc.stdin!.on('error', () => {})
      proc.stdin!.end(text)
    })

  const speak = async (text: string, voiceId: string): Promise<Pcm> => {
    const voice = spec.voices.find((v) => v.id === voiceId)
    if (disposed || !voice || deps.binary === null || job || !installed() || !(await verified())) {
      throw new LocalVoiceError('local-missing')
    }
    // After two failures in a row the engine rests, instead of failing at every message.
    if (Date.now() < pausedUntil) throw new LocalVoiceError(pausedFor)
    try {
      await writeFile(path(spec.config.name), spec.config.text(path))
      const wav = await run(deps.binary, voice.file, await spec.prepare(text))
      const pcm = decodeWav(spec.repair(wav))
      failures = 0
      return pcm
    } catch (e) {
      const code = e instanceof LocalVoiceError ? e.code : 'local-failed'
      if (++failures >= 2) {
        pausedUntil = Date.now() + PAUSE_MS
        pausedFor = code
      }
      throw new LocalVoiceError(code)
    }
  }

  const synthesize = (text: string, voiceId: string): Promise<Pcm> => {
    const next = queue.then(() => speak(text, voiceId))
    queue = next.catch(() => {})
    return next
  }

  const kill = (): void => {
    child?.kill('SIGKILL')
  }
  process.on('exit', kill)

  return {
    id: spec.id,
    state,
    download,
    cancel,
    remove,
    synthesize,
    handles: (voiceId: string): boolean => spec.voices.some((v) => v.id === voiceId),
    voices: (): TtsVoice[] =>
      deps.binary !== null && !job && installed()
        ? spec.voices.map(({ id, label, lang }) => ({ id, label, lang, kind: 'neural' as const }))
        : [],
    /** On quit: nothing keeps running; a cut download goes on next time. */
    dispose: (): void => {
      disposed = true
      abort?.abort()
      kill()
      process.off('exit', kill)
    }
  }
}

export type LocalEngine = ReturnType<typeof createLocalEngine>
