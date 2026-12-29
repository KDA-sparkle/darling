import type { IpcMainInvokeEvent } from 'electron'

// Les handlers sensibles (coffre, capture de token) ne répondent qu'aux pages de
// l'app elle-même. Les fenêtres Discord (connexion, rafraîchissement, clearance)
// n'ont pas de preload et ne peuvent pas les appeler ; ce contrôle refuse aussi
// une frame qui aurait été naviguée ailleurs.
export function trustedSender(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev && url.startsWith(dev)) return true
  return url.startsWith('file://')
}

/** Enveloppe un handler ipcMain.handle : refuse l'appel d'une frame non fiable. */
export function guarded<A extends unknown[], R>(fn: (e: IpcMainInvokeEvent, ...args: A) => R) {
  return (e: IpcMainInvokeEvent, ...args: A): R => {
    if (!trustedSender(e)) throw new Error('untrusted-sender')
    return fn(e, ...args)
  }
}
