// PCM plumbing without ffmpeg: WAV and MP3 in, speed and volume, Opus out.
import OpusScript from 'opusscript'

export interface Pcm {
  samples: Float32Array
  rate: number
}

export const OPUS_RATE = 48000
export const FRAME_SAMPLES = 960 // 20 ms

export async function decodeMp3(data: Uint8Array): Promise<Pcm> {
  // ESM-only package: loaded on demand from the CommonJS main bundle.
  const { MPEGDecoder } = await import('mpg123-decoder')
  const dec = new MPEGDecoder()
  await dec.ready
  try {
    const out = dec.decode(data)
    if (!out.samplesDecoded) throw new Error('empty-audio')
    return { samples: Float32Array.from(out.channelData[0]), rate: out.sampleRate }
  } finally {
    dec.free()
  }
}

/** 8 or 16 bit PCM WAV, first channel only. A streamed header may lie about sizes. */
export function decodeWav(data: Buffer): Pcm {
  if (data.length < 44 || data.toString('ascii', 0, 4) !== 'RIFF') throw new Error('bad-wav')
  let channels = 1
  let rate = 0
  let bits = 16
  for (let at = 12; at + 8 <= data.length; ) {
    const id = data.toString('ascii', at, at + 4)
    const size = data.readUInt32LE(at + 4)
    const body = at + 8
    if (id === 'fmt ') {
      channels = data.readUInt16LE(body + 2)
      rate = data.readUInt32LE(body + 4)
      bits = data.readUInt16LE(body + 14)
    } else if (id === 'data') {
      const step = (bits / 8) * channels
      if (!rate || (bits !== 16 && bits !== 8)) break
      const n = Math.floor(Math.min(size, data.length - body) / step)
      if (!n) throw new Error('empty-audio')
      const samples = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        samples[i] = bits === 16 ? data.readInt16LE(body + i * step) / 32768 : (data[body + i * step] - 128) / 128
      }
      return { samples, rate }
    }
    at = body + size + (size % 2)
  }
  throw new Error('bad-wav')
}

/** Long loops hand the main process back every few milliseconds. */
const SLICE_MS = 8
function breather(): () => Promise<void> | void {
  let since = performance.now()
  return () => {
    if (performance.now() - since < SLICE_MS) return
    return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      since = performance.now()
    })
  }
}

const int16 = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 32767)))

export function encodeWav({ samples, rate }: Pcm): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + samples.length * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(int16(samples[i]), 44 + i * 2)
  return out
}

/** Changes the tempo but not the pitch (WSOLA: overlap the best matching windows). */
export async function stretch(pcm: Pcm, speed: number): Promise<Pcm> {
  const breathe = breather()
  if (Math.abs(speed - 1) < 0.01) return pcm
  const x = pcm.samples
  const win = Math.round(pcm.rate * 0.03) & ~1
  const hop = win / 2
  const seek = Math.round(pcm.rate * 0.008)
  if (x.length < win * 3) return pcm
  const out = new Float32Array(Math.ceil(x.length / speed) + win)
  let prev = 0
  let written = 0
  for (let k = 0; ; k++) {
    await breathe()
    const nominal = Math.round(k * hop * speed)
    if (nominal + win + seek >= x.length) break
    let best = nominal
    if (k > 0) {
      const target = prev + hop
      let score = -Infinity
      for (let p = Math.max(0, nominal - seek); p <= nominal + seek; p += 2) {
        let dot = 0
        let energy = 1e-9
        for (let i = 0; i < hop; i += 2) {
          dot += x[p + i] * (x[target + i] ?? 0)
          energy += x[p + i] * x[p + i]
        }
        const s = dot / Math.sqrt(energy)
        if (s > score) {
          score = s
          best = p
        }
      }
    }
    const at = k * hop
    for (let i = 0; i < win; i++) {
      // Hann windows at half overlap add up to 1; the very first half stays flat.
      const g = k === 0 && i < hop ? 1 : 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win)
      out[at + i] += x[best + i] * g
    }
    prev = best
    written = at + win
  }
  return { samples: out.subarray(0, written), rate: pcm.rate }
}

export function gain(pcm: Pcm, volume: number): Pcm {
  if (volume === 1) return pcm
  return { samples: pcm.samples.map((v) => Math.max(-1, Math.min(1, v * volume))), rate: pcm.rate }
}

export async function shape(pcm: Pcm, speed: number, volume: number): Promise<Pcm> {
  return gain(await stretch(pcm, speed), volume)
}

/** A sound that starts or stops in the middle of a wave clicks: 5 ms of fade, too short to take a syllable. */
const FADE = 240
/** What the encoder holds back: without this much silence after it, the end of a sound never comes out. */
const LOOKAHEAD = 312

/** Opus packets of 20 ms, 48 kHz stereo, what Discord expects. */
export async function toOpusFrames(pcm: Pcm): Promise<Buffer[]> {
  const breathe = breather()
  const ratio = pcm.rate / OPUS_RATE
  const total = Math.floor(pcm.samples.length / ratio)
  const enc = new OpusScript(OPUS_RATE, 2, OpusScript.Application.AUDIO)
  const frames: Buffer[] = []
  try {
    const frame = Buffer.alloc(FRAME_SAMPLES * 4)
    for (let start = 0; total && start < total + LOOKAHEAD; start += FRAME_SAMPLES) {
      for (let i = 0; i < FRAME_SAMPLES; i++) {
        const k = start + i
        const pos = k * ratio
        const a = pcm.samples[Math.floor(pos)] ?? 0
        const b = pcm.samples[Math.floor(pos) + 1] ?? a
        const fade = Math.max(0, Math.min(1, k / FADE, (total - 1 - k) / FADE))
        const v = int16((a + (b - a) * (pos % 1)) * fade)
        frame.writeInt16LE(v, i * 4)
        frame.writeInt16LE(v, i * 4 + 2)
      }
      frames.push(Buffer.from(enc.encode(frame, FRAME_SAMPLES)))
      await breathe()
    }
  } finally {
    enc.delete()
  }
  return frames
}
