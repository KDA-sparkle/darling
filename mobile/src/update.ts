// Self-update from the GitHub releases (sideloaded app, no store).
//
// Every release carries darling-remote.json next to the APK. Check and download
// are automatic; the install itself always needs one tap, Android asks for it.
import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { http } from './link/http'

const REPO = 'https://github.com/KDA-sparkle/darling/releases'
const MANIFEST = `${REPO}/latest/download/darling-remote.json`
const CHECK_EVERY_MS = 6 * 3600 * 1000

export interface UpdateInfo {
  version: string
  url: string
  sha256: string
}

interface UpdaterPlugin {
  download(o: { url: string; sha256: string }): Promise<{ bytes: number }>
  install(): Promise<{ needsPermission: boolean }>
}
const Updater = registerPlugin<UpdaterPlugin>('Updater')

/** -1, 0 or 1. Plain x.y.z only; anything else counts as 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const p = (s: string): number[] => (/^\d+\.\d+\.\d+$/.test(s) ? s.split('.').map(Number) : [0, 0, 0])
  const [x, y] = [p(a), p(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

/** Only an APK of this repository's releases is ever downloaded. */
export function parseManifest(text: string): UpdateInfo | null {
  try {
    const m = JSON.parse(text) as Partial<UpdateInfo>
    if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) return null
    if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(m.sha256)) return null
    if (typeof m.url !== 'string' || !m.url.startsWith(`${REPO}/download/`) || !m.url.endsWith('.apk')) return null
    return { version: m.version, url: m.url, sha256: m.sha256 }
  } catch {
    return null
  }
}

let lastCheck = 0

/** The newer release, or null (up to date, offline, or not on a phone). */
export async function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  if (!Capacitor.isNativePlatform()) return null
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return null
  lastCheck = Date.now()
  try {
    const [r, info] = await Promise.all([http('GET', MANIFEST), CapApp.getInfo()])
    if (r.status !== 200) {
      lastCheck = 0 // failed check: try again next time
      return null
    }
    const m = parseManifest(r.text)
    return m && compareVersions(m.version, info.version) > 0 ? m : null
  } catch {
    lastCheck = 0
    return null
  }
}

/** Download, check the SHA-256, then open the system install screen. */
export async function installUpdate(u: UpdateInfo): Promise<'installing' | 'permission'> {
  await Updater.download({ url: u.url, sha256: u.sha256 })
  const r = await Updater.install()
  return r.needsPermission ? 'permission' : 'installing'
}
