// Electron side of the local voices: where their files are, and the IPC.
import { app, BrowserWindow, ipcMain } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { TTS_LOCAL, type TtsLocalState } from '../../../shared/ttsLocal'
import { createLocalEngine, type LocalEngine, type LocalEngineDeps } from './neuralVoice'
import { LOCAL_ENGINES } from './pocketFrench'

/** The program shipped with the app (scripts/fetch-pocket-tts.mjs), x64 Windows and Linux only. */
function binaryOf(name: string): string | null {
  const os = process.platform === 'win32' ? 'win' : process.platform === 'linux' ? 'linux' : null
  if (!os || process.arch !== 'x64') return null
  const base = app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'resources', name, os)
  const file = join(base, os === 'win' ? `${name}.exe` : name)
  return existsSync(file) ? file : null
}

export function setupLocalVoice(
  getWindow: () => BrowserWindow | null,
  log: LocalEngineDeps['log']
): { engines: LocalEngine[]; dispose: () => void } {
  const root = join(app.getPath('userData'), 'ttsbot', 'voices')
  const state = (): TtsLocalState[] => engines.map((e) => e.state())
  const changed = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(TTS_LOCAL.event, state())
  }
  const engines: LocalEngine[] = LOCAL_ENGINES.map((spec) =>
    createLocalEngine(spec, { root, binary: binaryOf(spec.binary), fetch, changed, log })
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

  return {
    engines,
    dispose: () => {
      for (const e of engines) e.dispose()
      for (const channel of Object.values(TTS_LOCAL)) if (channel !== TTS_LOCAL.event) ipcMain.removeHandler(channel)
    }
  }
}
