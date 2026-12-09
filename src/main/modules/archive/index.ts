import { BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { MA, type MaMessage, type MaSearchOpts, type MaSummary } from '@shared/archive'

const MAX_RECORDS = 600_000

interface Record {
  ts: number
  channelId: string
  channel: string
  guild: string
  content: string
}

// Parse a Discord export channel.json for a friendly channel + guild name.
function channelMeta(dir: string): { id: string; name: string; guild: string } {
  try {
    const raw = JSON.parse(readFileSync(join(dir, 'channel.json'), 'utf8')) as {
      id?: string
      name?: string
      type?: number
      guild?: { name?: string }
      recipients?: string[]
    }
    const id = raw.id ?? dir
    const guild = raw.guild?.name ?? (raw.type === 1 || raw.type === 3 ? 'Messages privés' : '—')
    let name = raw.name ?? ''
    if (!name) {
      if (raw.recipients?.length) name = `DM ${raw.recipients.join(', ').slice(0, 40)}`
      else name = id
    }
    return { id, name, guild }
  } catch {
    return { id: dir, name: dir, guild: '—' }
  }
}

// Parse messages.csv (fallback) — columns: ID,Timestamp,Contents,Attachments.
function parseCsv(text: string): { ts: string; content: string }[] {
  const out: { ts: string; content: string }[] = []
  const rows = text.split(/\r?\n/)
  // naive CSV with quoted fields
  const parseRow = (line: string): string[] => {
    const cells: string[] = []
    let cur = ''
    let inQ = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (inQ) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"'
          i++
        } else if (c === '"') inQ = false
        else cur += c
      } else if (c === '"') inQ = true
      else if (c === ',') {
        cells.push(cur)
        cur = ''
      } else cur += c
    }
    cells.push(cur)
    return cells
  }
  for (let i = 1; i < rows.length; i++) {
    if (!rows[i].trim()) continue
    const cells = parseRow(rows[i])
    if (cells.length >= 3) out.push({ ts: cells[1], content: cells[2] })
  }
  return out
}

export function setupArchive(getWindow: () => BrowserWindow | null): () => void {
  let records: Record[] = []

  // Find the folder that actually holds the per-channel subfolders.
  const resolveMessagesDir = (folder: string): string => {
    const candidates = [join(folder, 'messages'), join(folder, 'Messages'), folder]
    for (const c of candidates) {
      if (existsSync(c) && statSync(c).isDirectory()) {
        const entries = readdirSync(c)
        if (entries.some((e) => /^c?\d{5,}/.test(e) && statSync(join(c, e)).isDirectory())) return c
      }
    }
    return join(folder, 'messages')
  }

  const buildIndex = (folder: string): MaSummary => {
    records = []
    const base = resolveMessagesDir(folder)
    const channelsOut: { id: string; name: string; guild: string; count: number }[] = []
    let dirs: string[] = []
    try {
      dirs = readdirSync(base).filter((e) => {
        try {
          return statSync(join(base, e)).isDirectory()
        } catch {
          return false
        }
      })
    } catch {
      dirs = []
    }

    for (const d of dirs) {
      if (records.length >= MAX_RECORDS) break
      const dir = join(base, d)
      const meta = channelMeta(dir)
      let count = 0
      const jsonPath = join(dir, 'messages.json')
      const csvPath = join(dir, 'messages.csv')
      try {
        if (existsSync(jsonPath)) {
          const arr = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
            Timestamp?: string
            timestamp?: string
            Contents?: string
            contents?: string
          }[]
          for (const m of arr) {
            const content = (m.Contents ?? m.contents ?? '').trim()
            if (!content) continue
            const ts = Date.parse(m.Timestamp ?? m.timestamp ?? '') || 0
            records.push({ ts, channelId: meta.id, channel: meta.name, guild: meta.guild, content })
            count++
            if (records.length >= MAX_RECORDS) break
          }
        } else if (existsSync(csvPath)) {
          for (const m of parseCsv(readFileSync(csvPath, 'utf8'))) {
            const content = m.content.trim()
            if (!content) continue
            records.push({
              ts: Date.parse(m.ts) || 0,
              channelId: meta.id,
              channel: meta.name,
              guild: meta.guild,
              content
            })
            count++
            if (records.length >= MAX_RECORDS) break
          }
        }
      } catch {
        /* skip bad channel */
      }
      if (count) channelsOut.push({ ...meta, count })
    }

    channelsOut.sort((a, b) => b.count - a.count)
    let oldest: number | null = null
    let newest: number | null = null
    for (const r of records) {
      if (!r.ts) continue
      if (oldest === null || r.ts < oldest) oldest = r.ts
      if (newest === null || r.ts > newest) newest = r.ts
    }
    return { channels: channelsOut, total: records.length, oldest, newest, folder }
  }

  ipcMain.handle(MA.pickFolder, async (): Promise<string | null> => {
    const win = getWindow()
    const res = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      : { canceled: true, filePaths: [] as string[] }
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0]
  })

  ipcMain.handle(MA.index, (_e, folder: string): MaSummary => buildIndex(folder))

  ipcMain.handle(MA.search, (_e, opts: MaSearchOpts) => {
    const start = Date.now()
    const q = (opts.query ?? '').toLowerCase().trim()
    const from = opts.from ? Date.parse(opts.from) : null
    const to = opts.to ? Date.parse(opts.to) + 86_400_000 : null // inclusive day
    const limit = Math.max(1, Math.min(1000, opts.limit || 200))
    const offset = Math.max(0, opts.offset || 0)

    const hits: MaMessage[] = []
    let total = 0
    for (const r of records) {
      if (opts.channelId && r.channelId !== opts.channelId) continue
      if (from !== null && r.ts && r.ts < from) continue
      if (to !== null && r.ts && r.ts > to) continue
      if (q && !r.content.toLowerCase().includes(q)) continue
      total++
      if (total > offset && hits.length < limit) {
        hits.push({ ts: r.ts, channel: r.channel, guild: r.guild, content: r.content })
      }
    }
    return { matches: hits, total, tookMs: Date.now() - start }
  })

  ipcMain.handle(MA.clear, () => {
    records = []
  })

  return () => {
    records = []
    ipcMain.removeHandler(MA.pickFolder)
    ipcMain.removeHandler(MA.index)
    ipcMain.removeHandler(MA.search)
    ipcMain.removeHandler(MA.clear)
  }
}
