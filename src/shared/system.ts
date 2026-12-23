// Contract for the "About" page's live system panel (RAM, CPU, drives, versions).

export interface DiskInfo {
  /** Mount id, e.g. "C:" on Windows or the data path elsewhere. */
  name: string
  /** Volume label, when known. */
  label?: string
  /** Total size, in bytes. */
  total: number
  /** Free space, in bytes. */
  free: number
}

export interface SysInfo {
  /** Darling app version. */
  app: string
  electron: string
  chrome: string
  node: string
  /** OS type + release, e.g. "Windows_NT 10.0.26300". */
  os: string
  arch: string
  /** CPU model of the first core. */
  cpu: string
  /** Logical core count. */
  cpuCount: number
  /** Overall CPU usage since the previous sample, 0..1. */
  cpuLoad: number
  /** System RAM, in bytes. */
  mem: { total: number; free: number }
  /** Every fixed/removable drive with a known size. Empty if none could be read. */
  disks: DiskInfo[]
  /** Process uptime, in seconds. */
  uptime: number
}

export const SYS = {
  info: 'sys:info'
} as const

export interface SysApi {
  info(): Promise<SysInfo>
}
