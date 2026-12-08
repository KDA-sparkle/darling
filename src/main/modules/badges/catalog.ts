import { app } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const GAMES_CDN_URL = 'https://cdn.discordapp.com/detectables/games.json'
const USER_AGENT = 'Mozilla/5.0'

export interface BgGame {
  id: string
  name: string
  exe: string
}

interface Executable {
  os?: string
  name?: string
}
interface Detectable {
  id?: string
  name?: string
  executables?: Executable[]
}

function cacheFile(): string {
  const dir = join(app.getPath('userData'), 'badges')
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* exists */
  }
  return join(dir, 'games.json')
}

function winExe(game: Detectable): string {
  for (const e of game.executables ?? []) {
    if (e.os === 'win32' && e.name) return e.name
  }
  return 'game.exe'
}

function parse(raw: string): BgGame[] {
  const data = JSON.parse(raw) as Detectable[]
  const games: BgGame[] = []
  const seen = new Set<string>()
  for (const entry of data) {
    const id = String(entry.id ?? '')
    if (!/^\d+$/.test(id) || seen.has(id)) continue
    if (!(entry.executables ?? []).some((e) => e.os === 'win32' && e.name)) continue
    seen.add(id)
    games.push({ id, name: entry.name ?? 'Unknown', exe: winExe(entry) })
  }
  return games
}

async function download(): Promise<string> {
  const r = await fetch(GAMES_CDN_URL, { headers: { 'User-Agent': USER_AGENT } })
  if (!r.ok) throw new Error(`catalog ${r.status}`)
  const raw = await r.text()
  try {
    writeFileSync(cacheFile(), raw, 'utf8')
  } catch {
    /* best-effort cache */
  }
  return raw
}

/** Load the detectable-games catalog (cached in userData, fetched if absent). */
export async function loadGames(): Promise<BgGame[]> {
  try {
    const raw = readFileSync(cacheFile(), 'utf8').trim()
    if (raw) {
      const g = parse(raw)
      if (g.length) return g
    }
  } catch {
    /* fall through to download */
  }
  try {
    return parse(await download())
  } catch {
    return []
  }
}
