// Electron simulé : coffre chiffré réversible, sessions par partition (un seul
// listener webRequest, comme le vrai), fenêtres qui jouent un scénario.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Listener = (d: { requestHeaders: Record<string, string> }, cb: (r: unknown) => void) => void

export const state = {
  userData: mkdtempSync(join(tmpdir(), 'darling-auth-')),
  encryption: true,
  windowsOpened: 0,
  /** Ce que fait une fenêtre chargée dans une partition. */
  onLoad: null as null | ((partition: string, emit: (auth: string) => void) => void),
  cookies: [] as { name: string; value: string }[],
  focused: false
}

const sessions = new Map<string, FakeSession>()
class FakeSession {
  listener: Listener | null = null
  registrations = 0
  webRequest = {
    onBeforeSendHeaders: (_filter: unknown, fn: Listener): void => {
      this.listener = fn // un seul listener : le dernier remplace le précédent
      this.registrations++
    }
  }
  cookies = { get: async () => state.cookies }
  emit(auth: string): void {
    this.listener?.({ requestHeaders: { Authorization: auth } }, () => undefined)
  }
}

export const session = {
  fromPartition(p: string): FakeSession {
    let s = sessions.get(p)
    if (!s) sessions.set(p, (s = new FakeSession()))
    return s
  },
  defaultSession: new FakeSession()
}

export const app = {
  getPath: (_n: string): string => state.userData,
  getVersion: (): string => '0.0.0-test',
  isPackaged: false
}

export const safeStorage = {
  isEncryptionAvailable: (): boolean => state.encryption,
  encryptString: (s: string): Buffer => Buffer.from('enc:' + Buffer.from(s, 'utf8').toString('hex'), 'utf8'),
  decryptString: (b: Buffer): string => {
    const t = b.toString('utf8')
    if (!t.startsWith('enc:')) throw new Error('decrypt failed')
    return Buffer.from(t.slice(4), 'hex').toString('utf8')
  }
}

const windows: BrowserWindow[] = []
export class BrowserWindow {
  destroyed = false
  partition: string
  constructor(opts: { webPreferences?: { partition?: string } } = {}) {
    this.partition = opts.webPreferences?.partition ?? ''
    state.windowsOpened++
    windows.push(this)
  }
  static getAllWindows(): BrowserWindow[] {
    return windows.filter((w) => !w.destroyed)
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  isFocused(): boolean {
    return state.focused
  }
  destroy(): void {
    this.destroyed = true
  }
  on(): this {
    return this
  }
  once(): this {
    return this
  }
  get webContents() {
    return { on: () => undefined, once: () => undefined, session: session.fromPartition(this.partition) }
  }
  async loadURL(): Promise<void> {
    const s = session.fromPartition(this.partition)
    setTimeout(() => state.onLoad?.(this.partition, (a) => s.emit(a)), 20)
  }
}

export const ipcMain = { handle: (): void => undefined, on: (): void => undefined }
export const shell = { openExternal: async (): Promise<void> => undefined }
export default { app, session, safeStorage, BrowserWindow, ipcMain, shell }
