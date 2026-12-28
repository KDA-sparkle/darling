// Contract for the Backup Center, exports all of Darling's local data (settings,
// vault, saved webhooks, scheduled messages, stats, templates…) into one backup
// file, and restores it. Fully local, no network. The backup can contain the
// DPAPI-encrypted vault, so it only restores on the same Windows user, and must
// be kept private.

export interface BkItem {
  path: string // relative to userData
  bytes: number
}

export interface BkInfo {
  fileCount: number
  totalBytes: number
  items: BkItem[]
}

export interface BkExportResult {
  ok: boolean
  cancelled?: boolean
  path?: string
  count?: number
  /** Files left out: too big, unreadable or over the size limit. */
  missing?: string[]
  error?: string
}

export interface BkImportResult {
  ok: boolean
  cancelled?: boolean
  restored?: number
  error?: string
}

export const BK = {
  info: 'bk:info',
  export: 'bk:export',
  import: 'bk:import'
} as const

export interface BkApi {
  info(): Promise<BkInfo>
  exportBackup(): Promise<BkExportResult>
  importBackup(): Promise<BkImportResult>
}

export const BACKUP_VERSION = 1
export const BACKUP_EXT = 'darlingbackup'
