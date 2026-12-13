import { ipcMain } from 'electron'
import { VL, type VlCategory, type VlItem, type VlResult } from '@shared/valorant'
import { moduleLog } from '../../logging'

const flog = moduleLog('valorant')
const BASE = 'https://valorant-api.com/v1'
const CACHE_TTL_MS = 5 * 60_000

interface ApiRecord {
  uuid?: string
  displayName?: string
  description?: string
  displayIcon?: string | null
  fullPortrait?: string | null
  splash?: string | null
  largeArt?: string | null
  fullIcon?: string | null
  titleText?: string | null
  role?: { displayName?: string } | null
  shopData?: { cost?: number } | null
  category?: string
  [k: string]: unknown
}

interface CategoryDef {
  endpoint: string
  map: (r: ApiRecord) => VlItem
}

const clean = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim()
const weaponCat = (c?: string): string[] => (c ? [c.split('::').pop() || c] : [])

const CATEGORIES: Record<Exclude<VlCategory, 'version'>, CategoryDef> = {
  agents: {
    endpoint: 'agents?isPlayableCharacter=true',
    map: (r) => ({
      id: String(r.uuid),
      name: clean(r.displayName),
      image: r.displayIcon || r.fullPortrait || null,
      desc: clean(r.description),
      tags: r.role?.displayName ? [clean(r.role.displayName)] : []
    })
  },
  weapons: {
    endpoint: 'weapons',
    map: (r) => ({
      id: String(r.uuid),
      name: clean(r.displayName),
      image: r.displayIcon || null,
      desc: r.shopData?.cost != null ? `${r.shopData.cost} creds` : '',
      tags: weaponCat(r.category)
    })
  },
  skins: {
    endpoint: 'weapons/skins',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.displayIcon || null, desc: '', tags: [] })
  },
  sprays: {
    endpoint: 'sprays',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.fullIcon || r.displayIcon || null, desc: '', tags: [] })
  },
  buddies: {
    endpoint: 'buddies',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.displayIcon || null, desc: '', tags: [] })
  },
  maps: {
    endpoint: 'maps',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.splash || r.displayIcon || null, desc: '', tags: [] })
  },
  gamemodes: {
    endpoint: 'gamemodes',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.displayIcon || null, desc: clean(r.description), tags: [] })
  },
  bundles: {
    endpoint: 'bundles',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.displayIcon || null, desc: clean(r.description), tags: [] })
  },
  playercards: {
    endpoint: 'playercards',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.largeArt || r.displayIcon || null, desc: '', tags: [] })
  },
  currencies: {
    endpoint: 'currencies',
    map: (r) => ({ id: String(r.uuid), name: clean(r.displayName), image: r.displayIcon || null, desc: '', tags: [] })
  }
}

const cache = new Map<string, { at: number; items: VlItem[] }>()

export function setupValorant(): () => void {
  ipcMain.handle(VL.fetch, async (_e, category: VlCategory, query: string): Promise<VlResult> => {
    const q = clean(query).toLowerCase()
    try {
      if (category === 'version') {
        const res = await fetch(`${BASE}/version`)
        const body = (await res.json()) as { data?: Record<string, unknown> }
        const d = body.data || {}
        const items: VlItem[] = [
          {
            id: 'version',
            name: `Valorant ${String(d.version ?? '?')}`,
            image: null,
            desc: `build ${String(d.riotClientBuild ?? d.buildVersion ?? '?')}`,
            tags: [`client ${String(d.riotClientVersion ?? '?')}`]
          }
        ]
        return { items, error: null }
      }

      const def = CATEGORIES[category]
      if (!def) return { items: [], error: 'catégorie inconnue' }

      const cached = cache.get(category)
      let all: VlItem[]
      if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        all = cached.items
      } else {
        const res = await fetch(`${BASE}/${def.endpoint}`, { signal: AbortSignal.timeout(12_000) })
        if (!res.ok) return { items: [], error: `API ${res.status}` }
        const body = (await res.json()) as { data?: ApiRecord[] }
        const data = Array.isArray(body.data) ? body.data : []
        all = data.filter((r) => r && r.uuid && r.displayName).map(def.map)
        cache.set(category, { at: Date.now(), items: all })
      }

      const items = q ? all.filter((it) => it.name.toLowerCase().includes(q)) : all
      return { items: items.slice(0, 120), error: null }
    } catch (err) {
      flog.warn(`fetch ${category} : ${(err as Error).message}`)
      return { items: [], error: (err as Error).message }
    }
  })

  flog.info('module Valorant Fetcher prêt')

  return () => {
    ipcMain.removeHandler(VL.fetch)
  }
}
