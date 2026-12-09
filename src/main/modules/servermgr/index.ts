import { BrowserWindow, ipcMain } from 'electron'
import { SM, type SmGuild, type SmLink, type SmState } from '@shared/servermgr'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import ServerManager from './manager.js'

const flog = moduleLog('servermgr')

interface ManagerLike {
  isConnected(id: string): boolean
  connect(id: string, token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  guilds(id: string): SmGuild[]
  leave(id: string, guildId: string): Promise<void>
  disconnect(id: string): void
  stopAll(): void
}

export function setupServerMgr(getWindow: () => BrowserWindow | null): () => void {
  const manager = new (ServerManager as unknown as { new (): ManagerLike })()
  const meta = new Map<string, { link: SmLink; error: string | null; tag: string | null }>()

  const label = (id: string): string => listEntries().find((e) => e.id === id)?.label ?? id

  const state = (accountId: string | null): SmState => {
    const m = accountId ? meta.get(accountId) : null
    return {
      accountId,
      link: m?.link ?? 'offline',
      error: m?.error ?? null,
      tag: m?.tag ?? null,
      guilds: accountId && m?.link === 'online' ? manager.guilds(accountId) : []
    }
  }
  const push = (accountId: string | null): SmState => {
    const s = state(accountId)
    getWindow()?.webContents.send(SM.event, s)
    return s
  }

  const connect = async (accountId: string): Promise<SmState> => {
    const token = revealEntry(accountId)
    if (!token) {
      meta.set(accountId, { link: 'error', error: 'token-introuvable', tag: null })
      flog.warn(`connexion impossible (${label(accountId)}) : token introuvable`)
      return push(accountId)
    }
    meta.set(accountId, { link: 'connecting', error: null, tag: null })
    push(accountId)
    const res = await manager.connect(accountId, token)
    if (res.ok) {
      meta.set(accountId, { link: 'online', error: null, tag: res.tag ?? null })
      const s = state(accountId)
      flog.info(`connecté : ${res.tag ?? label(accountId)} — ${s.guilds.length} serveur(s)`)
      getWindow()?.webContents.send(SM.event, s)
      return s
    }
    meta.set(accountId, { link: 'error', error: res.error ?? 'échec', tag: null })
    flog.error(`connexion échouée (${label(accountId)}) : ${res.error ?? '?'}`)
    return push(accountId)
  }

  ipcMain.handle(SM.connect, (_e, accountId: string): Promise<SmState> => connect(accountId))

  ipcMain.handle(SM.refresh, (_e, accountId: string): SmState => push(accountId))

  ipcMain.handle(SM.leave, async (_e, accountId: string, guildIds: string[]): Promise<SmState> => {
    if (!manager.isConnected(accountId)) return push(accountId)
    let ok = 0
    for (const gid of guildIds) {
      try {
        await manager.leave(accountId, gid)
        ok++
        flog.info(`[${label(accountId)}] serveur quitté : ${gid}`)
        await new Promise((r) => setTimeout(r, 600)) // gentle pacing between leaves
      } catch (err) {
        flog.warn(`[${label(accountId)}] échec quitter ${gid} : ${(err as Error).message}`)
      }
    }
    flog.info(`[${label(accountId)}] ${ok}/${guildIds.length} serveur(s) quitté(s)`)
    return push(accountId)
  })

  ipcMain.handle(SM.disconnect, (_e, accountId: string): void => {
    manager.disconnect(accountId)
    meta.set(accountId, { link: 'offline', error: null, tag: null })
    push(accountId)
  })

  return () => {
    try {
      manager.stopAll()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(SM.connect)
    ipcMain.removeHandler(SM.refresh)
    ipcMain.removeHandler(SM.leave)
    ipcMain.removeHandler(SM.disconnect)
  }
}
