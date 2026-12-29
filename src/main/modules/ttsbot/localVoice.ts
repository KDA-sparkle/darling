// Electron side of the local voices: where their files are, the licences, and the IPC.
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LOCKED_VOICES } from '../../../shared/ttsCatalogue'
import { TTS_LOCAL, type TtsLocalState } from '../../../shared/ttsLocal'
import { LOCAL_ENGINES } from './localEngines'
import { createLine, createLocalEngine, type LocalEngine, type LocalEngineDeps, type LocalEngineSpec } from './neuralVoice'

/** Licence texts shipped with the app, by engine. */
const LICENCES: Record<string, string> = { 'supertonic-3': 'supertonic-3-OpenRAIL-M.txt' }

/** What scripts/fetch-*.mjs put next to the app, x64 Windows and Linux only. */
function shipped(folder: string, name: (os: 'win' | 'linux') => string): string | null {
  const os = process.platform === 'win32' ? 'win' : process.platform === 'linux' ? 'linux' : null
  if (!os || process.arch !== 'x64') return null
  const base = app.isPackaged ? join(process.resourcesPath, folder) : join(app.getAppPath(), 'resources', folder, os)
  const file = join(base, name(os))
  return existsSync(file) ? file : null
}

function programOf(spec: LocalEngineSpec): Pick<LocalEngineDeps, 'binary' | 'lead'> {
  if (spec.program === 'binary') return { binary: shipped('pocket-tts', (os) => (os === 'win' ? 'pocket-tts.exe' : 'pocket-tts')) }
  const script = shipped('supertonic', () => 'supertonic-worker.cjs')
  return script ? { binary: process.execPath, lead: [script] } : { binary: null }
}

export interface Licences {
  accepted: (engine: string) => boolean
  accept: (engine: string) => void
}

export function setupLocalVoice(
  getWindow: () => BrowserWindow | null,
  log: LocalEngineDeps['log'],
  licences: Licences
): { engines: LocalEngine[]; dispose: () => void } {
  const root = join(app.getPath('userData'), 'ttsbot', 'voices')
  const state = (): TtsLocalState[] => engines.map((e) => e.state())
  const changed = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(TTS_LOCAL.event, state())
  }
  // One line for all of them: two engines at once would take too much memory.
  const line = createLine()
  const engines: LocalEngine[] = LOCAL_ENGINES.map((spec) =>
    createLocalEngine(spec, { root, ...programOf(spec), line, accepted: () => licences.accepted(spec.id), fetch, changed, log })
  )
  const find = (id: unknown): LocalEngine | undefined => engines.find((e) => e.id === id)

  ipcMain.handle(TTS_LOCAL.state, async () => {
    await Promise.all(engines.map((e) => e.ready()))
    return state()
  })
  ipcMain.handle(TTS_LOCAL.download, (_e, id: string) => {
    void find(id)?.download()
    return state()
  })
  ipcMain.handle(TTS_LOCAL.cancel, async (_e, id: string) => {
    await find(id)?.cancel()
    return state()
  })
  ipcMain.handle(TTS_LOCAL.remove, async (_e, id: string) => {
    await find(id)?.remove()
    return state()
  })
  ipcMain.handle(TTS_LOCAL.accept, (_e, id: string) => {
    if (find(id) && LICENCES[id]) {
      licences.accept(id)
      changed()
    }
    return state()
  })
  ipcMain.handle(TTS_LOCAL.licence, async (_e, id: string) => {
    if (!find(id) || !LICENCES[id]) return ''
    const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
    return readFile(join(base, 'licences', LICENCES[id]), 'utf8').catch(() => '')
  })
  // Only an id comes from the window: the address is one of the catalogue, never its words.
  ipcMain.handle(TTS_LOCAL.listen, async (_e, voiceId: unknown) => {
    const voice = LOCKED_VOICES.find((v) => v.id === voiceId)
    if (!voice) return false
    await shell.openExternal(voice.listen)
    return true
  })

  return {
    engines,
    dispose: () => {
      for (const e of engines) e.dispose()
      for (const channel of Object.values(TTS_LOCAL)) if (channel !== TTS_LOCAL.event) ipcMain.removeHandler(channel)
    }
  }
}
