// Supertonic 3 on ONNX Runtime: reads the text on stdin and writes a 16-bit WAV on stdout.
// Run by Electron with ELECTRON_RUN_AS_NODE=1: supertonic-worker.cjs <model folder> <voice 0-9> [steps].
// With `--probe` it only loads ONNX Runtime and leaves. Shipped next to node_modules
// by scripts/fetch-supertonic.mjs.
// Inference adapted from supertone-oss-archive/supertonic nodejs/helper.js, (c) 2025 Supertone Inc., MIT.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const ort = require('onnxruntime-node')

const [dir, voice, steps = '8'] = process.argv.slice(2)
if (dir === '--probe') process.exit(0)

const VOICES = 10
const OPTIONS = { intraOpNumThreads: 4, interOpNumThreads: 1, logSeverityLevel: 3 }
const floats = (data, dims) => new ort.Tensor('float32', data, dims)
const ones = (n) => floats(new Float32Array(n).fill(1), [1, 1, n])

/** voice.bin: six int64 sizes, then the "ttl" styles of all voices, then their "dp" styles. */
function styleOf(index) {
  const raw = readFileSync(join(dir, 'voice.bin'))
  const d = [0, 1, 2, 3, 4, 5].map((i) => Number(raw.readBigInt64LE(i * 8)))
  if (d[0] !== VOICES || !(index >= 0 && index < VOICES)) throw new Error('voice')
  const part = (start, a, b) => {
    const at = 48 + (start + index * a * b) * 4
    return floats(new Float32Array(raw.buffer.slice(raw.byteOffset + at, raw.byteOffset + at + a * b * 4)), [1, a, b])
  }
  return { ttl: part(0, d[1], d[2]), dp: part(d[0] * d[1] * d[2], d[4], d[5]) }
}

function idsOf(text) {
  const raw = readFileSync(join(dir, 'unicode_indexer.bin'))
  const clean = text
    .normalize('NFKD')
    .replace(/\p{Extended_Pictographic}/gu, '')
    // The model reads its language from <fr>...</fr>: a message must not write its own.
    .replace(/[<>]/g, ' ')
    .replace(/[–‑—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’´`]/g, "'")
    .replace(/[_[\]|/#→←]/g, ' ')
    .replace(/[♥☆♡©\\]/g, '')
    .replace(/ ([,.!?;:'])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const full = '<fr>' + (/[.!?;:,'")\]}…»]$/.test(clean) ? clean : clean + '.') + '</fr>'
  const ids = []
  for (let i = 0; i < full.length; i++) {
    const id = raw.readInt32LE(full.charCodeAt(i) * 4)
    if (id >= 0) ids.push(BigInt(id))
  }
  return new ort.Tensor('int64', BigInt64Array.from(ids), [1, ids.length])
}

async function speak(text) {
  const load = (name) => ort.InferenceSession.create(join(dir, name), OPTIONS)
  const [duration, encoder, estimator, vocoder] = await Promise.all(
    ['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx'].map(load)
  )
  const cfg = JSON.parse(readFileSync(join(dir, 'tts.json'), 'utf8'))
  const rate = cfg.ae.sample_rate
  const chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor
  const depth = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor

  const style = styleOf(Number(voice))
  const text_ids = idsOf(text)
  const text_mask = ones(text_ids.dims[1])
  const seconds = (await duration.run({ text_ids, style_dp: style.dp, text_mask })).duration.data[0]
  const { text_emb } = await encoder.run({ text_ids, style_ttl: style.ttl, text_mask })

  const samples = Math.floor(seconds * rate)
  const length = Math.ceil(samples / chunk)
  const dims = [1, depth, length]
  const latent_mask = ones(length)
  const total = Number(steps)
  let latent = Float32Array.from({ length: depth * length }, () =>
    Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
  )
  for (let step = 0; step < total; step++) {
    const out = await estimator.run({
      noisy_latent: floats(latent, dims),
      text_emb,
      style_ttl: style.ttl,
      text_mask,
      latent_mask,
      total_step: floats(Float32Array.of(total), [1]),
      current_step: floats(Float32Array.of(step), [1])
    })
    latent = out.denoised_latent.data
  }
  const wav = (await vocoder.run({ latent: floats(latent, dims) })).wav_tts.data
  return { samples: wav.subarray(0, Math.min(wav.length, samples)), rate }
}

function wavOf({ samples, rate }) {
  const out = Buffer.alloc(44 + samples.length * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(out.length - 8, 4)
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
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2))
  return out
}

const input = []
process.stdin.on('data', (c) => input.push(c))
process.stdin.on('end', () => {
  speak(Buffer.concat(input).toString('utf8')).then(
    (r) => {
      if (process.env.SHOW_RSS) process.stderr.write('rss ' + Math.round(process.resourceUsage().maxRSS / 1000) + '\n')
      process.stdout.write(wavOf(r), () => process.exit(0))
    },
    // The error may carry the text: only a code leaves.
    () => process.exit(1)
  )
})
