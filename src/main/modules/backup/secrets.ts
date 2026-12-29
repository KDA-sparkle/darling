import { safeStorage } from 'electron'
import { execFile } from 'node:child_process'
import { createDecipheriv } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { blobSum } from '../../auth/fingerprint'

// A backup's secrets are sealed with the key of the install that made it, kept in
// its "Local State". That file is never restored (Chromium rewrites its own on
// quit, and replacing the key would lose what this install already holds): each
// secret is opened with the backup's key and sealed again with the current one.

export interface Restored {
  rel: string
  data: Buffer
}

// base64 of "v10", the prefix of every safeStorage blob on Windows
const BLOB = /^djEw[A-Za-z0-9+/]{36,}={0,2}$/

const UNPROTECT =
  "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
  "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String([Console]::In.ReadLine()),$null,'CurrentUser'))"

/** The key of a "Local State", or null: another PC or Windows account, or none. */
function backupKey(localState: Buffer): Promise<Buffer | null> {
  let sealed: Buffer
  try {
    const b64 = (JSON.parse(localState.toString('utf8')) as { os_crypt?: { encrypted_key?: string } }).os_crypt?.encrypted_key
    sealed = Buffer.from(b64 ?? '', 'base64')
  } catch {
    return Promise.resolve(null)
  }
  if (process.platform !== 'win32' || sealed.subarray(0, 5).toString() !== 'DPAPI') return Promise.resolve(null)
  const shell = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((done) => {
    // the key goes through pipes only, never on a command line
    const child = execFile(shell, ['-NoProfile', '-NonInteractive', '-Command', UNPROTECT], { windowsHide: true, timeout: 30_000 }, (err, out) => {
      const key = err ? null : Buffer.from(out.trim(), 'base64')
      done(key?.length === 32 ? key : null)
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(sealed.subarray(5).toString('base64') + '\n')
  })
}

/** Chromium writes its key a few seconds after the very first launch: wait for it. */
export async function keyOnDisk(userData: string, patienceMs = 20_000): Promise<boolean> {
  if (process.platform !== 'win32' || !safeStorage.isEncryptionAvailable()) return true
  for (const end = Date.now() + patienceMs; ; await new Promise((r) => setTimeout(r, 500))) {
    try {
      const state = JSON.parse(readFileSync(join(userData, 'Local State'), 'utf8')) as { os_crypt?: { encrypted_key?: string } }
      if (state.os_crypt?.encrypted_key) return true
    } catch {
      /* not written yet */
    }
    if (Date.now() >= end) return false
  }
}

function open(key: Buffer, blob: string): string | null {
  try {
    const raw = Buffer.from(blob, 'base64')
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(3, 15))
    d.setAuthTag(raw.subarray(-16))
    return Buffer.concat([d.update(raw.subarray(15, -16)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

function readable(blob: string): boolean {
  try {
    safeStorage.decryptString(Buffer.from(blob, 'base64'))
    return true
  } catch {
    return false
  }
}

/** Every blob string of a JSON document; `swap` may replace it. */
function eachBlob(node: unknown, swap: (blob: string) => string): void {
  if (!node || typeof node !== 'object') return
  const obj = node as Record<string, unknown>
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v !== 'string' || !BLOB.test(v)) {
      eachBlob(v, swap)
      continue
    }
    const sealed = swap(v)
    obj[k] = sealed
    // the account vault keeps a checksum of `enc`: it follows the re-seal
    if (k === 'enc' && sealed !== v && obj.sum === blobSum(v)) obj.sum = blobSum(sealed)
  }
}

/**
 * Re-seals in place what this install cannot read yet. Returns the files still
 * holding secrets it cannot open: they are restored as they are.
 */
export async function reseal(files: Restored[], localState: Buffer | undefined): Promise<Set<string>> {
  const foreign = new Set<string>()
  if (!safeStorage.isEncryptionAvailable()) return foreign
  const pending: { file: Restored; doc: unknown }[] = []
  for (const file of files) {
    if (!file.data.includes('djEw')) continue
    try {
      const doc: unknown = JSON.parse(file.data.toString('utf8'))
      let locked = false
      eachBlob(doc, (b) => {
        locked ||= !readable(b)
        return b
      })
      if (locked) pending.push({ file, doc })
    } catch {
      /* not JSON: nothing sealed by the app */
    }
  }
  if (!pending.length) return foreign
  const key = localState ? await backupKey(localState) : null
  for (const { file, doc } of pending) {
    let changed = false
    eachBlob(doc, (b) => {
      if (readable(b)) return b
      const plain = key && open(key, b)
      if (plain === null) {
        foreign.add(file.rel)
        return b
      }
      changed = true
      return safeStorage.encryptString(plain).toString('base64')
    })
    if (changed) file.data = Buffer.from(JSON.stringify(doc, null, 2), 'utf8')
  }
  return foreign
}
