// Contract for the DB Search module — a local file-content search utility
// (generic recursive text search over a chosen folder, like a visual findstr).

export interface DsMatch {
  file: string
  line: number
  text: string
}

export interface DsProgress {
  scanned: number
  matches: number
  current: string
}

export interface DsResult {
  matches: DsMatch[]
  filesScanned: number
  truncated: boolean
  tookMs: number
  cancelled: boolean
}

export const DS = {
  pickFolder: 'ds:pickFolder',
  search: 'ds:search',
  cancel: 'ds:cancel',
  progress: 'ds:progress'
} as const

export interface DsSearchOptions {
  folder: string
  term: string
  caseSensitive?: boolean
  wholeWord?: boolean
  maxResults?: number
}

export interface DsApi {
  pickFolder(): Promise<string | null>
  search(opts: DsSearchOptions): Promise<DsResult>
  cancel(): Promise<void>
  onProgress(cb: (p: DsProgress) => void): () => void
}
