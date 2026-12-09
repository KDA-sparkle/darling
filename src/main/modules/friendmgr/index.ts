import { BrowserWindow, ipcMain } from 'electron'
import { FR, type FrRelation, type FrState, type FrType } from '@shared/friendmgr'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'

const flog = moduleLog('friendmgr')

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) discord/1.0.9175 Chrome/128.0.6613.186 Electron/32.2.7 Safari/537.36'
const API = 'https://discord.com/api/v9'

interface RawUser {
  id: string
  username?: string
  global_name?: string | null
  avatar?: string | null
}
interface RawRelation {
  id: string
  type: number // 1 friend, 2 blocked, 3 incoming, 4 outgoing
  user?: RawUser
}

const TYPE_MAP: Record<number, FrType> = { 1: 'friend', 2: 'blocked', 3: 'incoming', 4: 'outgoing' }

function avatarUrl(u: RawUser | undefined): string | null {
  if (!u) return null
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
  return 'https://cdn.discordapp.com/embed/avatars/0.png'
}

export function setupFriendMgr(getWindow: () => BrowserWindow | null): () => void {
  // accountId -> last known relations (so mutations can update without a refetch)
  const cache = new Map<string, FrRelation[]>()
  const label = (id: string): string => listEntries().find((e) => e.id === id)?.label ?? id

  const headers = (token: string): Record<string, string> => ({
    Authorization: token,
    'Content-Type': 'application/json',
    'User-Agent': USER_AGENT
  })

  const state = (accountId: string | null, link: FrState['link'], error: string | null): FrState => ({
    accountId,
    link,
    error,
    relations: accountId ? cache.get(accountId) ?? [] : []
  })
  const push = (s: FrState): FrState => {
    getWindow()?.webContents.send(FR.event, s)
    return s
  }

  const load = async (accountId: string): Promise<FrState> => {
    const token = revealEntry(accountId)
    if (!token) return push(state(accountId, 'error', 'token-introuvable'))
    push(state(accountId, 'loading', null))
    try {
      const r = await fetch(`${API}/users/@me/relationships`, { headers: headers(token) })
      if (!r.ok) {
        const text = await r.text().catch(() => '')
        flog.warn(`chargement échoué (${label(accountId)}) : HTTP ${r.status} ${text.slice(0, 120)}`)
        return push(state(accountId, 'error', `HTTP ${r.status}`))
      }
      const raw = (await r.json()) as RawRelation[]
      const relations: FrRelation[] = (Array.isArray(raw) ? raw : [])
        .filter((x) => TYPE_MAP[x.type])
        .map((x) => ({
          id: x.id,
          type: TYPE_MAP[x.type],
          username: x.user?.username ?? x.id,
          globalName: x.user?.global_name ?? null,
          avatar: avatarUrl(x.user)
        }))
      cache.set(accountId, relations)
      flog.info(`${label(accountId)} — ${relations.length} relation(s) chargée(s)`)
      return push(state(accountId, 'ready', null))
    } catch (e) {
      return push(state(accountId, 'error', (e as Error).message))
    }
  }

  const mutate = async (accountId: string, userId: string, method: 'DELETE' | 'PUT'): Promise<boolean> => {
    const token = revealEntry(accountId)
    if (!token) return false
    try {
      const r = await fetch(`${API}/users/@me/relationships/${userId}`, {
        method,
        headers: headers(token),
        body: method === 'PUT' ? '{}' : undefined
      })
      return r.ok
    } catch {
      return false
    }
  }

  ipcMain.handle(FR.load, (_e, accountId: string): Promise<FrState> => load(accountId))

  ipcMain.handle(FR.remove, async (_e, accountId: string, userIds: string[]): Promise<FrState> => {
    let ok = 0
    const current = cache.get(accountId) ?? []
    const removed = new Set<string>()
    for (const uid of userIds) {
      if (await mutate(accountId, uid, 'DELETE')) {
        ok++
        removed.add(uid)
      }
      await new Promise((r) => setTimeout(r, 500)) // gentle pacing
    }
    cache.set(accountId, current.filter((rel) => !removed.has(rel.id)))
    flog.info(`[${label(accountId)}] ${ok}/${userIds.length} relation(s) supprimée(s)`)
    return push(state(accountId, 'ready', null))
  })

  ipcMain.handle(FR.accept, async (_e, accountId: string, userId: string): Promise<FrState> => {
    const okRes = await mutate(accountId, userId, 'PUT')
    if (okRes) {
      const current = cache.get(accountId) ?? []
      cache.set(
        accountId,
        current.map((rel) => (rel.id === userId ? { ...rel, type: 'friend' as FrType } : rel))
      )
      flog.info(`[${label(accountId)}] demande acceptée : ${userId}`)
    } else {
      flog.warn(`[${label(accountId)}] accept échoué : ${userId}`)
    }
    return push(state(accountId, 'ready', null))
  })

  return () => {
    ipcMain.removeHandler(FR.load)
    ipcMain.removeHandler(FR.remove)
    ipcMain.removeHandler(FR.accept)
  }
}
