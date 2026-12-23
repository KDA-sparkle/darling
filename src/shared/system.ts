// Contract for the "About" page's live system panel (RAM, storage, versions).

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
  /** System RAM, in bytes. */
  mem: { total: number; free: number }
  /** Free/total space of the volume holding the app's data, in bytes. null if unavailable. */
  disk: { total: number; free: number } | null
  /** Process uptime, in seconds. */
  uptime: number
}

export const SYS = {
  info: 'sys:info'
} as const

export interface SysApi {
  info(): Promise<SysInfo>
}
