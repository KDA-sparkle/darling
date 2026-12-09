// Contract for the Local Message Archive module — index and search your OWN
// Discord data export (the "package" you request from Discord), fully offline.
// It reads the export's messages/ folder (channel.json + messages.json/.csv),
// builds an in-memory index, and lets you filter by keyword, channel and date.

export interface MaChannel {
  id: string
  name: string
  guild: string
  count: number
}

export interface MaMessage {
  ts: number
  channel: string
  guild: string
  content: string
}

export interface MaSummary {
  channels: MaChannel[]
  total: number
  oldest: number | null
  newest: number | null
  folder: string
}

export interface MaSearchOpts {
  query: string
  channelId: string // '' = all
  from: string // ISO date or ''
  to: string
  limit: number
  offset: number
}

export interface MaResult {
  matches: MaMessage[]
  total: number
  tookMs: number
}

export const MA = {
  pickFolder: 'ma:pickFolder',
  index: 'ma:index',
  search: 'ma:search',
  clear: 'ma:clear'
} as const

export interface MaApi {
  pickFolder(): Promise<string | null>
  index(folder: string): Promise<MaSummary>
  search(opts: MaSearchOpts): Promise<MaResult>
  clear(): Promise<void>
}
