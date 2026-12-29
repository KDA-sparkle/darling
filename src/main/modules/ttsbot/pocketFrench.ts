// Pocket TTS (Kyutai), French. Another local engine is one more LocalEngineSpec in
// LOCAL_ENGINES. Every address is pinned and every file is checked by SHA-256.
import { sayFrench } from './frenchSpeech'
import type { LocalEngineSpec } from './neuralVoice'

const BASE =
  'https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/french/'

/** pocket_tts/config/french.yaml of v4.0.2, with local files instead of hf:// ones. */
const CONFIG = `weights_path: __MODEL__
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
    num_layers: 6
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

export const POCKET_FRENCH: LocalEngineSpec = {
  id: 'pocket-french',
  dir: 'pocket-french-1e08e6a',
  binary: 'pocket-tts',
  files: [
    { name: 'model.safetensors', url: BASE + 'model.safetensors', size: 219029196, sha256: '56366cfed6c25bfcd3bf4c61e66e06efaf52e78a5d06e1dcade1c588495bc699' },
    { name: 'tokenizer.json', url: BASE + 'tokenizer.json', size: 246403, sha256: '6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f' },
    { name: 'estelle.safetensors', url: BASE + 'embeddings/estelle.safetensors', size: 7571256, sha256: 'd9efd55657f74ba9483caec23f9fd1d155e121b058feef86af3760d54ea8aa15' },
    { name: 'javert.safetensors', url: BASE + 'embeddings/javert.safetensors', size: 6145848, sha256: 'de53da3263a749289bfed884faab4aba87541133828af506412f88becd3adbc1' }
  ],
  voices: [
    { id: 'n:estelle', label: 'Estelle', lang: 'fr-FR', file: 'estelle.safetensors' },
    { id: 'n:javert', label: 'Javert (accent)', lang: 'fr-FR', file: 'javert.safetensors' }
  ],
  env: { HF_HUB_OFFLINE: '1' },
  config: {
    name: 'voice.yaml',
    text: (path) =>
      CONFIG.replace(/__MODEL__/g, () => quoted(path('model.safetensors'))).replace('__TOKENIZER__', () => quoted(path('tokenizer.json')))
  },
  // The text goes through stdin: never a command line, never a file.
  args: (path, voice) => ['generate', '--quiet', '--config', path('voice.yaml'), '--voice', path(voice), '--text', '-', '--output-path', '-'],
  probe: ['--help'],
  prepare: sayFrench,
  // Streamed output announces no data: the real size is written in its place.
  repair: (wav) => {
    if (wav.length > 44 && wav.toString('ascii', 36, 40) === 'data') wav.writeUInt32LE(wav.length - 44, 40)
    return wav
  }
}

export const LOCAL_ENGINES: LocalEngineSpec[] = [POCKET_FRENCH]
