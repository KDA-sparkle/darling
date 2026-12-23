import { ipcMain, app } from 'electron'
import os from 'node:os'
import { statfs } from 'node:fs/promises'
import { SYS, type SysInfo } from '../shared/system'

/** Registers the sys:info handler used by the About page. Returns a disposer. */
export function setupSystem(): () => void {
  ipcMain.handle(SYS.info, async (): Promise<SysInfo> => {
    const cpus = os.cpus()
    let disk: SysInfo['disk'] = null
    try {
      // The volume that holds the app's data (userData) is the one that matters.
      const s = await statfs(app.getPath('userData'))
      disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }
    } catch {
      disk = null
    }
    return {
      app: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      os: `${os.type()} ${os.release()}`,
      arch: process.arch,
      cpu: cpus[0]?.model?.trim() || 'unknown',
      cpuCount: cpus.length,
      mem: { total: os.totalmem(), free: os.freemem() },
      disk,
      uptime: process.uptime()
    }
  })
  return () => ipcMain.removeHandler(SYS.info)
}
