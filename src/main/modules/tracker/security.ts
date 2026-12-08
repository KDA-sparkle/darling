import { statSync } from 'node:fs'
import path from 'node:path'
import type { z } from 'zod'
import { HttpsUrlSchema } from '@tracker-shared/schemas'

/** Only https links are ever handed to the OS browser. */
export function validateExternalUrl(url: string): string | null {
  const r = HttpsUrlSchema.safeParse(url)
  return r.success ? null : 'Only https:// links can be opened'
}

const LAUNCH_EXTENSIONS = new Set(['.exe', '.lnk'])

/**
 * Validate a user-configured game launch target. Must be an existing local
 * .exe or .lnk given as an absolute path. Network (UNC) paths, device paths and
 * relative paths are refused. Re-checked immediately before every launch.
 */
export function validateShortcutPath(p: string, platform: NodeJS.Platform = process.platform): string | null {
  if (typeof p !== 'string' || p.length < 3 || p.length > 1024) return 'Invalid path'
  if (/[\0\r\n]/.test(p)) return 'Invalid characters in path'
  const win = platform === 'win32'
  const lib = win ? path.win32 : path.posix
  if (win && (p.startsWith('\\\\') || p.startsWith('//'))) return 'Network and device paths are not allowed'
  if (win && !/^[A-Za-z]:[\\/]/.test(p)) return 'Path must be an absolute local path (e.g. C:\\Games\\game.exe)'
  if (!lib.isAbsolute(p)) return 'Path must be absolute'
  const ext = lib.extname(p).toLowerCase()
  if (!LAUNCH_EXTENSIONS.has(ext)) return 'Only .exe and .lnk files can be used as launch shortcuts'
  try {
    if (!statSync(p).isFile()) return 'Path is not a file'
  } catch {
    return 'File not found'
  }
  return null
}

export interface SenderInfo {
  senderId: number
  frameUrl: string | undefined
}

/**
 * IPC sender check: the call must come from our own window's top frame and the
 * frame must be showing our renderer (dev server origin or the packaged file).
 */
export function isTrustedSender(info: SenderInfo, trustedWebContentsId: number | null, devUrl: string | undefined): boolean {
  if (trustedWebContentsId === null || info.senderId !== trustedWebContentsId || !info.frameUrl) return false
  try {
    const u = new URL(info.frameUrl)
    if (devUrl) return u.origin === new URL(devUrl).origin
    return u.protocol === 'file:' && u.pathname.endsWith('/renderer/index.html')
  } catch {
    return false
  }
}

export class PayloadError extends Error {}

export function parsePayload<S extends z.ZodType>(schema: S, payload: unknown): z.infer<S> {
  const r = schema.safeParse(payload)
  if (!r.success) {
    const first = r.error.issues[0]
    throw new PayloadError(`Invalid payload${first ? ` at ${first.path.join('.') || '(root)'}: ${first.message}` : ''}`)
  }
  return r.data
}
