import { ipcMain, app } from 'electron'
import os from 'node:os'
import { statfs } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { SYS, type SysInfo, type DiskInfo } from '../shared/system'

// -- CPU load ---------------------------------------------------------------
// os.cpus() reports cumulative tick counts; usage is the drop in idle share
// between two samples. We keep the previous sample so each info() call returns
// the load since the last one (the renderer polls every ~2s).
let prevCpu: { idle: number; total: number } | null = null

function sampleCpu(): { idle: number; total: number } {
  let idle = 0
  let total = 0
  for (const c of os.cpus()) {
    const ti = c.times
    idle += ti.idle
    total += ti.user + ti.nice + ti.sys + ti.idle + ti.irq
  }
  return { idle, total }
}

function cpuLoad(): number {
  const s = sampleCpu()
  if (!prevCpu) {
    prevCpu = s
    return 0
  }
  const idleD = s.idle - prevCpu.idle
  const totalD = s.total - prevCpu.total
  prevCpu = s
  if (totalD <= 0) return 0
  return Math.min(1, Math.max(0, 1 - idleD / totalD))
}

// -- Disks ------------------------------------------------------------------
// Enumerating volumes is comparatively slow (it spawns PowerShell on Windows),
// so the result is cached briefly; RAM/CPU stay fresh on every call.
let disksCache: DiskInfo[] = []
let disksAt = 0
const DISK_TTL = 8000

function runPwsh(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    )
  })
}

async function readDisks(): Promise<DiskInfo[]> {
  if (process.platform === 'win32') {
    try {
      const out = await runPwsh(
        'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,Size,FreeSpace,VolumeName,DriveType | ConvertTo-Json -Compress'
      )
      const raw: unknown = JSON.parse(out)
      const rows = Array.isArray(raw) ? raw : [raw]
      const disks: DiskInfo[] = []
      for (const r of rows as Array<Record<string, unknown>>) {
        const size = Number(r.Size)
        const driveType = Number(r.DriveType)
        // 2 = removable, 3 = fixed local disk. Skip CD/empty/network/unknown.
        if (!(size > 0) || (driveType !== 2 && driveType !== 3)) continue
        const name = String(r.DeviceID ?? '')
        const label = typeof r.VolumeName === 'string' && r.VolumeName.length > 0 ? r.VolumeName : undefined
        disks.push({ name, label, total: size, free: Math.max(0, Number(r.FreeSpace) || 0) })
      }
      if (disks.length > 0) return disks.sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      /* fall through to the statfs fallback */
    }
  }
  // Cross-platform fallback: the volume that holds the app's data.
  try {
    const s = await statfs(app.getPath('userData'))
    return [{ name: app.getPath('userData'), total: s.blocks * s.bsize, free: s.bavail * s.bsize }]
  } catch {
    return []
  }
}

async function getDisks(): Promise<DiskInfo[]> {
  const now = Date.now()
  if (now - disksAt < DISK_TTL && disksCache.length > 0) return disksCache
  disksCache = await readDisks()
  disksAt = now
  return disksCache
}

/** Registers the sys:info handler used by the About page. Returns a disposer. */
export function setupSystem(): () => void {
  ipcMain.handle(SYS.info, async (): Promise<SysInfo> => {
    const cpus = os.cpus()
    const disks = await getDisks()
    return {
      app: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      os: `${os.type()} ${os.release()}`,
      arch: process.arch,
      cpu: cpus[0]?.model?.trim() || 'unknown',
      cpuCount: cpus.length,
      cpuLoad: cpuLoad(),
      mem: { total: os.totalmem(), free: os.freemem() },
      disks,
      uptime: process.uptime()
    }
  })
  return () => {
    ipcMain.removeHandler(SYS.info)
    prevCpu = null
    disksCache = []
    disksAt = 0
  }
}
