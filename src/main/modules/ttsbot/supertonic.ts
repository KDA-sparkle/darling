// Supertonic 3 (Supertone, OpenRAIL-M), on ONNX Runtime in a process of its own: the
// app's own executable running as Node on scripts/supertonic-worker.cjs. The int8
// files are the conversion made by k2-fsa, pinned to one commit and checked by SHA-256.
import { FREE_VOICES } from '../../../shared/ttsCatalogue'
import { sayFrench } from './frenchSpeech'
import type { LocalEngineSpec } from './neuralVoice'

const BASE =
  'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/'
/** A second address for the same files (a folder of Darling's own), tried when the first fails. */
const MIRROR = ''

const file = (name: string, size: number, sha256: string): LocalEngineSpec['files'][number] => ({
  name,
  url: BASE + name,
  ...(MIRROR ? { mirror: MIRROR + name } : {}),
  size,
  sha256
})

export const SUPERTONIC: LocalEngineSpec = {
  id: 'supertonic-3',
  dir: 'supertonic-3-cca5a0e',
  program: 'electron-node',
  files: [
    file('duration_predictor.int8.onnx', 3700147, 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'),
    file('text_encoder.int8.onnx', 36416150, 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'),
    file('vector_estimator.int8.onnx', 78400833, '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd'),
    file('vocoder.int8.onnx', 25991073, 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152'),
    file('voice.bin', 517168, '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8'),
    file('unicode_indexer.bin', 262144, '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30'),
    file('tts.json', 8253, '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09')
  ],
  voices: FREE_VOICES.filter((v) => v.engine === 'supertonic-3').map((v) => ({ id: v.id, label: v.label ?? v.name, lang: 'fr-FR', file: v.file })),
  // Set for this child process only.
  env: { ELECTRON_RUN_AS_NODE: '1' },
  // The text goes through stdin: never a command line, never a file. 8 steps.
  args: (path, voice) => [path(''), voice, '8'],
  probe: ['--probe'],
  prepare: sayFrench,
  repair: (wav) => wav,
  licence: true
}
