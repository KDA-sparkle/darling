// The two free, keyless voice engines. Online: the Google Translate reading voice
// (unofficial, the text leaves the computer). System: Windows SAPI or espeak-ng.
// Text goes through stdin, never a command line or a file, and never into an error.
import { spawn } from 'node:child_process'
import type { TtsVoice } from '../../../shared/ttsbot'
import type { TtsLocalFailure } from '../../../shared/ttsLocal'
import { decodeMp3, decodeWav, type Pcm } from './audio'
import { unsymbolled } from './text'
import { isLockedVoice } from '../../../shared/ttsCatalogue'
import { LocalVoiceError, chunks, type LocalEngine } from './neuralVoice'
import { ONLINE_CODES, languageName, languageOf } from '../../../shared/ttsLanguages'

export const onlineVoices = (): TtsVoice[] =>
  ONLINE_CODES.map((lang) => ({ id: `g:${lang}`, label: languageName(lang, 'en'), lang, kind: 'online' }))

export interface Engines {
  fetch: typeof fetch
  /** Runs a system speech command and returns what it printed. */
  run: (cmd: string, args: string[], input: string) => Promise<Buffer>
  platform: NodeJS.Platform
  /** Downloaded voices that run on this computer. */
  local?: LocalEngine[]
}

const TIMEOUT_MS = 8000
const MAX_OUTPUT = 40_000_000

export function runProcess(cmd: string, args: string[], input: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let size = 0
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS * 2)
    child.stdout.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_OUTPUT) child.kill()
      else chunks.push(c)
    })
    child.on('error', () => {
      clearTimeout(timer)
      reject(new Error('system-voice-missing'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(Buffer.concat(chunks))
      else reject(new Error('system-voice-failed'))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

const powershell = (): string =>
  `${process.env['SystemRoot'] ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`

const PS_HEAD = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;`
const PS_LIST = `${PS_HEAD}$s.GetInstalledVoices()|?{$_.Enabled}|%{$_.VoiceInfo.Name+'|'+$_.VoiceInfo.Culture.Name}`
const PS_SPEAK = `${PS_HEAD}$j=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))|ConvertFrom-Json;$s.SelectVoice($j.voice);$m=New-Object IO.MemoryStream;$s.SetOutputToWaveStream($m);$s.Speak($j.text);$s.SetOutputToNull();[Console]::Out.Write([Convert]::ToBase64String($m.ToArray()))`

const psArgs = (script: string): string[] => [
  '-NoProfile',
  '-NonInteractive',
  '-EncodedCommand',
  Buffer.from(script, 'utf16le').toString('base64')
]

/** Neither a Latin letter nor a digit, but something: a French voice would make noise of it. */
const unreadable = (text: string): boolean => !/[\p{Script=Latin}\p{N}]/u.test(text) && /[\p{L}\p{Extended_Pictographic}]/u.test(text)

export function createEngines(deps: Engines) {
  let systemList: Promise<TtsVoice[]> | null = null

  const listSystem = async (): Promise<TtsVoice[]> => {
    if (deps.platform === 'win32') {
      const out = await deps.run(powershell(), psArgs(PS_LIST), '')
      return out
        .toString('utf8')
        .split(/\r?\n/)
        .flatMap((line) => {
          const [name, lang] = line.trim().split('|')
          return name && lang ? [{ id: `s:${name}`, label: name, lang, kind: 'system' as const }] : []
        })
    }
    const out = await deps.run('espeak-ng', ['--voices'], '')
    return out
      .toString('utf8')
      .split('\n')
      .slice(1)
      .flatMap((line) => {
        const lang = line.trim().split(/\s+/)[1]
        return lang
          ? [{ id: `s:${lang}`, label: `eSpeak ${lang}`, lang, kind: 'system' as const }]
          : []
      })
  }

  const systemVoices = (): Promise<TtsVoice[]> => {
    systemList ??= listSystem().catch(() => {
      systemList = null
      return []
    })
    return systemList
  }

  const online = async (text: string, lang: string): Promise<Pcm> => {
    const parts: Pcm[] = []
    for (const part of chunks(text)) {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(part)}`
      let body: Uint8Array
      try {
        const r = await deps.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
        if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('audio/')) throw new Error('refused')
        body = new Uint8Array(await r.arrayBuffer())
      } catch {
        // The original error may carry the URL, and the URL carries the text.
        throw new Error('online-voice-failed')
      }
      parts.push(await decodeMp3(body))
    }
    if (!parts.length) throw new Error('empty-audio')
    const samples = new Float32Array(parts.reduce((n, p) => n + p.samples.length, 0))
    let at = 0
    for (const p of parts) {
      samples.set(p.samples, at)
      at += p.samples.length
    }
    return { samples, rate: parts[0].rate }
  }

  const silence = (): Pcm => ({ samples: new Float32Array(0), rate: 24000 })

  const system = async (raw: string, voice: string): Promise<Pcm> => {
    const text = unsymbolled(raw)
    if (!/[\p{L}\p{N}]/u.test(text)) return silence()
    if (deps.platform === 'win32') {
      const input = Buffer.from(JSON.stringify({ voice, text }), 'utf8').toString('base64')
      const out = await deps.run(powershell(), psArgs(PS_SPEAK), input)
      return decodeWav(Buffer.from(out.toString('ascii'), 'base64'))
    }
    return decodeWav(await deps.run('espeak-ng', ['-v', voice, '--stdout', '--stdin'], text))
  }

  /** After a failure the online voice is skipped for a while, not retried on every message. */
  let onlineDownUntil = 0

  /**
   * Speaks with the asked voice, or else with one of the same language from the
   * other engine, or else with the closest local voice. `fallback` tells that the
   * asked voice was not the one heard, or even the asked language.
   */
  const other = async (
    text: string,
    voiceId: string,
    allowOnline: boolean,
    serverVoice = 'g:fr-FR'
  ): Promise<Pcm & { fallback: false | 'engine' | 'language' }> => {
    const [kind, name] = [voiceId.slice(0, 1), voiceId.slice(2)]
    const locals = await systemVoices()
    const local = locals.find((v) => v.id === voiceId)
    const lang = kind === 'g' ? name : (local?.lang ?? 'fr-FR')
    const same =
      local ??
      locals.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
      locals.find((v) => languageOf(v.lang) === languageOf(lang))
    const closest = (): TtsVoice | undefined =>
      [serverVoice.startsWith('n:') ? 'fr' : languageOf(serverVoice.slice(2)), 'en', 'fr']
        .map((l) => locals.find((v) => v.id === serverVoice) ?? locals.find((v) => languageOf(v.lang) === l))
        .find(Boolean) ?? locals[0]
    const viaOnline = async (): Promise<Pcm> => {
      try {
        return await online(text, lang)
      } catch (e) {
        onlineDownUntil = Date.now() + 60_000
        throw e
      }
    }

    if (kind === 's' && local) {
      try {
        return { ...(await system(text, name)), fallback: false }
      } catch (e) {
        if (!allowOnline) throw e
        return { ...(await viaOnline()), fallback: 'engine' }
      }
    }
    if (allowOnline && (Date.now() >= onlineDownUntil || !locals.length)) {
      try {
        return { ...(await viaOnline()), fallback: kind === 'g' ? false : 'engine' }
      } catch (e) {
        if (!locals.length) throw e
      }
    }
    const backup = same ?? closest()
    if (!backup) throw new Error('no-voice')
    return { ...(await system(text, backup.id.slice(2))), fallback: same ? 'engine' : 'language' }
  }

  /** A local voice first; if it cannot read, the others do and `reason` says why. */
  const synthesize = async (
    text: string,
    voiceId: string,
    allowOnline: boolean,
    serverVoice = 'g:fr-FR',
    /** Aborted when nobody wants the message any more: nothing else is then tried. */
    signal?: AbortSignal,
    /** What the local voice is given; `text` is for the others. */
    localText = text,
    /** Said first, by the local voice only: whether a text can be read is judged without it. */
    notice = ''
  ): Promise<Pcm & { fallback: false | 'engine' | 'language'; reason?: TtsLocalFailure; noticed?: boolean }> => {
    // Last net: a locked voice is refused, never read by another one.
    if (isLockedVoice(voiceId)) throw new Error('voice-locked')
    if (!voiceId.startsWith('n:')) return other(text, voiceId, allowOnline, serverVoice)
    if (allowOnline && Date.now() >= onlineDownUntil && unreadable(text)) {
      // A failure here says nothing about the online voice: the local one reads instead.
      const read = await online(text, 'fr-FR').catch(() => null)
      if (read) return { ...read, fallback: false }
      signal?.throwIfAborted()
    }
    let reason: TtsLocalFailure = 'local-missing'
    const engine = deps.local?.find((e) => e.handles(voiceId))
    if (engine) {
      try {
        // Its voices are French: letters of other scripts are not given to them.
        const said = unsymbolled(localText.replace(/(?!\p{Script=Latin})\p{L}/gu, ' '))
        if (!/[\p{L}\p{N}]/u.test(said)) return { ...silence(), fallback: false }
        const spoken = notice ? `${notice} ${said}` : said
        return { ...(await engine.synthesize(spoken, voiceId, signal)), fallback: false, noticed: !!notice }
      } catch (e) {
        if (signal?.aborted) throw e
        reason = e instanceof LocalVoiceError ? e.code : 'local-failed'
      }
    }
    signal?.throwIfAborted()
    return { ...(await other(text, voiceId, allowOnline, serverVoice)), reason }
  }

  /** For a message no local voice can read: the online voice or nothing at all. */
  const onlineOnly = (text: string, voiceId: string): Promise<Pcm | null> =>
    online(text, voiceId.startsWith('g:') ? voiceId.slice(2) : 'fr-FR').catch(() => null)

  const localVoices = (): TtsVoice[] => (deps.local ?? []).flatMap((e) => e.voices())

  return { synthesize, onlineOnly, systemVoices, localVoices }
}

export type TtsEngines = ReturnType<typeof createEngines>
