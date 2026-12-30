// Pocket TTS (Kyutai), French. Every address is pinned and every file is checked by SHA-256.
import { FREE_VOICES, type TtsEngineId } from '../../../shared/ttsCatalogue'
import { sayFrench } from './frenchSpeech'
import type { LocalEngineSpec } from './neuralVoice'

const BASE = 'https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/'

/** pocket_tts/config/french.yaml of v4.0.2, with local files instead of hf:// ones; french_24l only has more layers. */
const config = (layers: number): string => `weights_path: __MODEL__
weights_path_without_voice_cloning: __MODEL__

remove_semicolons: true
# Replace characters that are absent from the training data.
replace_characters:
  '"': ''
  '“': ''
  '”': ''
  '„': ''
  '«': ''
  '»': ''
  '’': "'"
  '‘': "'"
  ':': ','
  '(': ''
  ')': ''
  '[': ''
  ']': ''
  '–': ','

flow_lm:
  insert_bos_before_voice: true
  dtype: float32
  flow:
    depth: 6
    dim: 512
  transformer:
    d_model: 1024
    hidden_scale: 4
    max_period: 10000
    num_heads: 16
    num_layers: ${layers}
  lookup_table:
    dim: 1024
    n_bins: 4000
    tokenizer: tokenizers
    tokenizer_path: __TOKENIZER__
  #weights_path: partial.safetensors

mimi:
  dtype: float32
  sample_rate: 24000
  inner_dim: 32
  outer_dim: 512
  channels: 1
  frame_rate: 12.5
  seanet:
    dimension: 512
    channels: 1
    n_filters: 64
    n_residual_layers: 1
    ratios:
    - 6
    - 5
    - 4
    kernel_size: 7
    residual_kernel_size: 3
    last_kernel_size: 3
    dilation_base: 2
    pad_mode: constant
    compress: 2
  transformer:
    d_model: 512
    num_heads: 8
    num_layers: 2
    layer_scale: 0.01
    context: 250
    dim_feedforward: 2048
    input_dimension: 512
    output_dimensions:
    - 512
  quantizer:
    dimension: 32
    output_dimension: 512
  #weights_path: codec.safetensors
`

/** A quoted YAML string with forward slashes, so that any folder name works. */
const quoted = (path: string): string => JSON.stringify(path.replace(/\\/g, '/'))

type Pinned = [name: string, size: number, sha256: string]

/** One French model of Pocket TTS: `folder` in the repository, its transformer depth and its files. */
const pocket = (id: TtsEngineId, folder: string, layers: number, files: Pinned[]): LocalEngineSpec => ({
  id,
  dir: `${id}-1e08e6a`,
  program: 'binary',
  files: files.map(([name, size, sha256]) => ({ name, size, sha256, url: `${BASE}${folder}/${/^(model|tokenizer)\./.test(name) ? '' : 'embeddings/'}${name}` })),
  voices: FREE_VOICES.filter((v) => v.engine === id).map((v) => ({ id: v.id, label: v.label ?? v.name, lang: 'fr-FR', file: v.file })),
  env: { HF_HUB_OFFLINE: '1' },
  config: {
    name: 'voice.yaml',
    text: (path) =>
      config(layers).replace(/__MODEL__/g, () => quoted(path('model.safetensors'))).replace('__TOKENIZER__', () => quoted(path('tokenizer.json')))
  },
  // The text goes through stdin: never a command line, never a file.
  args: (path, voice) => ['generate', '--quiet', '--config', path('voice.yaml'), '--voice', path(voice), '--text', '-', '--output-path', '-'],
  probe: ['--help'],
  prepare: sayFrench,
  // Written to a pipe, the program cannot go back to its header: it announces no
  // data, and on Windows only it then sends a second, complete header after the
  // sound. Read as sound, those 44 bytes are the click heard when the voice stops.
  repair: (wav) => {
    const end = wav.length - 44
    if (end >= 44 && wav.toString('ascii', end, end + 4) === 'RIFF' && wav.toString('ascii', end + 36, end + 40) === 'data') wav = wav.subarray(0, end)
    if (wav.length > 44 && wav.toString('ascii', 36, 40) === 'data') wav.writeUInt32LE(wav.length - 44, 40)
    return wav
  }
})

const TOKENIZER: Pinned = ['tokenizer.json', 246403, '6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f']

export const POCKET_FRENCH = pocket('pocket-french', 'french', 6, [
  ['model.safetensors', 219029196, '56366cfed6c25bfcd3bf4c61e66e06efaf52e78a5d06e1dcade1c588495bc699'],
  TOKENIZER,
  ['estelle.safetensors', 7571256, 'd9efd55657f74ba9483caec23f9fd1d155e121b058feef86af3760d54ea8aa15'],
  ['javert.safetensors', 6145848, 'de53da3263a749289bfed884faab4aba87541133828af506412f88becd3adbc1']
])

/** The 24-layer model: more natural, 2 to 3 times slower, about 2 GB of memory. */
export const POCKET_FRENCH_HD: LocalEngineSpec = {
  ...pocket('pocket-french-hd', 'french_24l', 24, [
    ['model.safetensors', 672178676, 'f1d2ac7f063b54b08f8fef5a6c10cd38bc10c3768adaab8c56ab7f7d411ac6e4'],
    TOKENIZER,
    ['estelle.safetensors', 30285152, '67e6a77965ff80c91755f29319521069ee3f41e70753afd1a64d7a35b54f48af']
  ]),
  // Per piece of 200 characters: the usual limit would call a slow PC a failure.
  timeoutMs: (chars) => 30_000 + chars * 100
}
