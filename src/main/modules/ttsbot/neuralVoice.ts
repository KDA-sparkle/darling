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
  /** Second address of the same file, tried when the first one fails. */
  mirror?: string
  size: number
  sha256: string
}

/** What an engine needs to be downloaded and run. `path` gives the place of one of its files. */
export interface LocalEngineSpec {
  id: string
  dir: string
  /** `binary`: a program shipped with the app. `electron-node`: the app's own executable running a script as Node. */
  program: 'binary' | 'electron-node'
  files: LocalFile[]
  voices: { id: string; label: string; lang: string; file: string }[]
  env: Record<string, string>
  /** A settings file the program reads, written before each run. */
  config?: { name: string; text: (path: (name: string) => string) => string }
  /** It reads the text on stdin and writes a WAV on stdout. */
  args: (path: (name: string) => string, voiceFile: string) => string[]
  prepare: (text: string) => Promise<string>
  repair: (wav: Buffer) => Buffer
  /** Arguments that make the program start and leave at once, to know that it can run. */
  probe: string[]
  /** Nothing is downloaded until its licence has been accepted. */
  licence?: boolean
  /** How long one piece may take, when this engine is slower than the others. */
  timeoutMs?: (chars: number) => number
}

interface Turn {
  owner: object
  run: () => Promise<void>
  fail: (e: Error) => void
}

/** The turns of the programs: engines that share a line never run two programs at once. */
export interface Line {
  waiting: Turn[]
  running: Turn | null
}

export const createLine = (): Line => ({ waiting: [], running: null })

const advance = (line: Line): void => {
  if (line.running) return
  const turn = (line.running = line.waiting.shift() ?? null)
  if (!turn) return
  void turn.run().finally(() => {
    line.running = null
    advance(line)
  })
}

export interface LocalEngineDeps {
  /** Folder of all downloaded voices. */
  root: string
  /** The program, or null where it cannot run. */
  binary: string | null
  /** Arguments that come before the engine's own: the script `electron-node` runs. */
  lead?: string[]
  /** Shared by the engines that must take turns; its own when absent. */
  line?: Line
  /** Whether the licence of this engine was accepted. */
  accepted?: () => boolean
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
/** Longest text read, counted once numbers are spelled out: about 35 s of speech. */
const MAX_SPOKEN = 600
/** A message is read in pieces of this size, and other messages take their turn in between. */
const PIECE = 200
const PROBE_MS = 20_000
/** A WAV that never gets louder than this is not speech. */
const SILENCE = 0.001

/** Frame of 20 ms louder than this: something is heard. */
const AUDIBLE = 0.01
/** A silence this long ends a sentence; shorter ones are inside the speech. */
const PAUSE_S = 0.5

/**
 * The model may go on mumbling after the text. Sound that starts again after more
 * silences than the punctuation explains is cut off, and so is what passes the
 * longest time this text can take. Null: too long, with no silence to cut at.
 * Limits set from Estelle: at most 0.08 s of speech a character, pauses aside.
 */
export function trimSpeech({ samples, rate }: Pcm, text: string): Pcm | null {
  const step = Math.round(rate / 50)
  const runs: [start: number, end: number][] = []
  for (let at = 0; at < samples.length; at += step) {
    const end = Math.min(at + step, samples.length)
    let sum = 0
    for (let i = at; i < end; i++) sum += samples[i] * samples[i]
    if (Math.sqrt(sum / (end - at)) <= AUDIBLE) continue
    const last = runs[runs.length - 1]
    if (last && at - last[1] < rate / 5) last[1] = end
    else runs.push([at, end])
  }
  if (!runs.length) return { samples, rate }
  const breaks = text.match(/[.,;:!?…\n]+(?=.*[\p{L}\p{N}])/gsu)?.length ?? 0
  const limit = (1.8 + text.length * 0.11 + breaks * 0.6) * rate
  /** Less speech than this cannot hold the whole text. */
  const least = text.length * 0.035 * rate
  let kept = runs.length
  let pauses = 0
  for (let i = 1; i < runs.length; i++) {
    if (runs[i][0] - runs[i - 1][1] < PAUSE_S * rate) continue
    if (++pauses > breaks && runs[i - 1][1] >= least) {
      kept = i
      break
    }
  }
  while (kept && runs[kept - 1][1] > limit) kept--
  if (kept === runs.length) return { samples, rate }
  // Cutting before the text can have been said would lose words.
  if (!kept || runs[kept - 1][1] < least) return null
  return { samples: samples.slice(0, runs[kept - 1][1] + Math.round(rate / 5)), rate }
}

/** Pieces of at most `max` characters, cut at a sentence or a word. */
export function chunks(text: string, max = 180): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > max) {
    const head = rest.slice(0, max + 1)
    let cut = Math.max(...['. ', '! ', '? ', ', ', ' : '].map((s) => head.lastIndexOf(s)))
    if (cut < max / 3) cut = head.lastIndexOf(' ')
    else cut += 1
    if (cut <= 0) cut = max
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

interface Turn {
  run: () => Promise<void>
  fail: (e: Error) => void
}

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
  const timeoutOf = deps.timeoutMs ?? spec.timeoutMs ?? ((chars: number) => 10_000 + chars * 40)

  let job: Promise<void> | null = null
  let abort: AbortController | null = null
  let received = 0
  let error: TtsLocalError | null = null
  let told = 0
  let child: ChildProcess | null = null
  const line = deps.line ?? createLine()
  const lead = deps.lead ?? []
  /** Marks this engine's turns in the line. */
  const me = {}
  const licensed = (): boolean => !spec.licence || deps.accepted?.() === true
  /** Settles once the program of this engine has left. */
  let busy: Promise<void> = Promise.resolve()
  let removing = false
  let probing: Promise<void> | null = null
  /** False once the program was found unable to start here. */
  let starts = true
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
      supported: deps.binary !== null && starts,
      broken: !starts,
      status: removing ? 'removing' : job ? 'downloading' : installed() ? 'installed' : have > 0 ? 'partial' : 'absent',
      needed: Math.max(0, total - onDisk()) + DISK_MARGIN,
      received: have,
      total,
      error,
      voices: spec.voices.map(({ id, label }) => ({ id, label })),
      ...(spec.licence ? { licence: licensed() ? ('accepted' as const) : ('needed' as const) } : {})
    }
  }

  const progress = (): void => {
    if (Date.now() - told < 250) return
    told = Date.now()
    deps.changed()
  }

  /** One file into `.partial`, resumed when the server allows it, renamed once its sum is right. */
  const fetchFrom = async (url: string, f: LocalFile, signal: AbortSignal, before: number): Promise<void> => {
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
      const res = await deps.fetch(url, {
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

  const fetchFile = (f: LocalFile, signal: AbortSignal, before: number): Promise<void> =>
    fetchFrom(f.url, f, signal, before).catch((e: unknown) => {
      if (!f.mirror || signal.aborted) throw e
      return fetchFrom(f.mirror, f, signal, before)
    })

  /** Starts the program once, so that nobody downloads a voice this system cannot run. */
  const ready = (): Promise<void> =>
    (probing ??= new Promise((done) => {
      if (deps.binary === null) return done()
      const proc = spawn(deps.binary, [...lead, ...spec.probe], { windowsHide: true, stdio: 'ignore', env: { ...process.env, ...spec.env } })
      // A slow start (antivirus) is not a refusal: killed by the timer, it stays allowed.
      const timer = setTimeout(() => proc.kill('SIGKILL'), PROBE_MS)
      const end = (ok: boolean): void => {
        clearTimeout(timer)
        if (!ok && starts) {
          starts = false
          deps.log('warn', 'le programme de la voix locale ne démarre pas sur ce système')
          deps.changed()
        }
        done()
      }
      proc.on('error', () => end(false))
      proc.on('exit', (code, signal) => end(code === 0 || signal !== null))
    }))

  const fetchAll = async (signal: AbortSignal): Promise<void> => {
    await ready()
    if (!starts) return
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
    if (job || disposed || removing || deps.binary === null || !licensed()) return job ?? Promise.resolve()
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
    if (removing || (!job && installed())) return
    await stop()
    error = null
    await erase()
    deps.changed()
  }

  /** Turns still waiting are given up at once; only the running program is waited for. */
  const giveUp = (): void => {
    for (const turn of line.waiting.filter((t) => t.owner === me)) {
      line.waiting.splice(line.waiting.indexOf(turn), 1)
      turn.fail(new LocalVoiceError('local-missing'))
    }
    child?.kill('SIGKILL')
  }

  const remove = async (): Promise<void> => {
    if (removing) return
    removing = true
    try {
      giveUp()
      deps.changed()
      await stop()
      await busy
      error = null
      failures = 0
      pausedUntil = 0
      await erase()
    } finally {
      removing = false
      deps.changed()
    }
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
      const proc = (child = spawn(binary, [...lead, ...spec.args(path, voiceFile)], {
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

  /** `work` when the program is free. Aborting takes it out of the line, or kills the program. */
  const inTurn = <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const settle = (): void => signal?.removeEventListener('abort', abort)
      const turn = {
        owner: me,
        run: (): Promise<void> => (busy = work().then(resolve, reject).finally(settle)),
        fail: (e: Error): void => {
          settle()
          reject(e)
        }
      }
      const abort = (): void => {
        const at = line.waiting.indexOf(turn)
        if (at >= 0) {
          line.waiting.splice(at, 1)
          turn.fail(new Error('cancelled'))
        } else if (line.running === turn) child?.kill('SIGKILL')
      }
      if (signal?.aborted) return reject(new Error('cancelled'))
      signal?.addEventListener('abort', abort, { once: true })
      line.waiting.push(turn)
      advance(line)
    })

  const speak = async (text: string, voiceId: string, signal?: AbortSignal): Promise<Pcm> => {
    const voice = spec.voices.find((v) => v.id === voiceId)
    const check = (): void => {
      signal?.throwIfAborted()
      if (disposed || removing || !voice || deps.binary === null || job || !installed()) throw new LocalVoiceError('local-missing')
    }
    check()
    await ready()
    if (!starts) throw new LocalVoiceError('local-failed')
    // After two failures in a row the engine rests, instead of failing at every message.
    if (Date.now() < pausedUntil) throw new LocalVoiceError(pausedFor)
    try {
      let spoken = await spec.prepare(text)
      if (spoken.length > MAX_SPOKEN) spoken = spoken.slice(0, MAX_SPOKEN).replace(/\s+\S*$/, '')
      const parts: Pcm[] = []
      for (const piece of chunks(spoken, PIECE)) {
        const part = await inTurn(async () => {
          check()
          if (!(await verified())) throw new LocalVoiceError('local-missing')
          if (spec.config) await writeFile(path(spec.config.name), spec.config.text(path))
          check()
          // One new try for speech that never ends, then the backup voice.
            for (let tries = 0; tries < 2; tries++) {
              const said = trimSpeech(decodeWav(spec.repair(await run(deps.binary!, voice!.file, piece))), piece)
              if (said) return said
              deps.log('warn', 'voix locale trop longue pour le texte')
            }
            throw new LocalVoiceError('local-failed')
        }, signal)
        parts.push(part)
      }
      const samples = new Float32Array(parts.reduce((n, x) => n + x.samples.length, 0))
      let at = 0
      for (const x of parts) {
        samples.set(x.samples, at)
        at += x.samples.length
      }
      if (!samples.some((v) => Math.abs(v) > SILENCE)) throw new LocalVoiceError('local-failed')
      failures = 0
      return { samples, rate: parts[0].rate }
    } catch (e) {
      // An abandoned message or a deleted voice says nothing about the engine.
      if (signal?.aborted) throw new Error('cancelled')
      if (removing) throw new LocalVoiceError('local-missing')
      const code = e instanceof LocalVoiceError ? e.code : 'local-failed'
      if (code !== 'local-missing' && ++failures >= 2) {
        pausedUntil = Date.now() + PAUSE_MS
        pausedFor = code
      }
      throw new LocalVoiceError(code)
    }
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
    synthesize: speak,
    ready,
    handles: (voiceId: string): boolean => spec.voices.some((v) => v.id === voiceId),
    voices: (): TtsVoice[] =>
      deps.binary !== null && starts && !job && !removing && installed()
        ? spec.voices.map(({ id, label, lang }) => ({ id, label, lang, kind: 'neural' as const }))
        : [],
    /** On quit: nothing keeps running; a cut download goes on next time. */
    dispose: (): void => {
      disposed = true
      abort?.abort()
      giveUp()
      process.off('exit', kill)
    }
  }
}

export type LocalEngine = ReturnType<typeof createLocalEngine>
