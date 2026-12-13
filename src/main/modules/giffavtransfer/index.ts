import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { GFT, type GftAccountRef, type GftBackup, type GftLog, type GftPreview, type GftState } from '@shared/giffavtransfer'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import { hub } from '../../selfbot/hub'
import { listGifKeys, mergeFavoriteGifs } from './proto'

const flog = moduleLog('giffavtransfer')
const MAX_LOGS = 80
/** Hub consumer id: holds a reference on each account's login only while working. */
const CONSUMER = 'giffavtransfer'

// The bits of discord.js-selfbot-v13's REST router we use.
interface ApiClient {
  api: {
    users(id: string): Record<string, (n: number) => {
      get(): Promise<{ settings?: string }>
      patch(opts: { data: { settings: string } }): Promise<{ settings?: string }>
    }>
  }
}

const settingsRoute = (c: ApiClient): ReturnType<ReturnType<ApiClient['api']['users']>[string]> =>
  c.api.users('@me')['settings-proto'](2)

export function setupGifFavTransfer(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'giffavtransfer')
  const file = join(dir, 'config.json')
  const backupDir = join(dir, 'backups')

  let sourceId: string | null = null
  let targetId: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.sourceId === 'string') sourceId = raw.sourceId
      if (typeof raw.targetId === 'string') targetId = raw.targetId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ sourceId, targetId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  let busy = false
  let preview: GftPreview | null = null
  let logs: GftLog[] = []

  const accounts = (): GftAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))
  const labelOf = (id: string | null): string => listEntries().find((e) => e.id === id)?.label ?? '?'

  // Backups are `<accountId>-<timestamp>.txt` files holding the raw base64 blob.
  const lastBackup = (id: string | null): GftBackup | null => {
    if (!id || !existsSync(backupDir)) return null
    let best: GftBackup | null = null
    for (const name of readdirSync(backupDir)) {
      if (!name.startsWith(`${id}-`) || !name.endsWith('.txt')) continue
      const path = join(backupDir, name)
      const at = statSync(path).mtimeMs
      if (!best || at > best.at) best = { accountId: id, file: path, at }
    }
    return best
  }
  const writeBackup = (id: string, settings: string): string => {
    if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true })
    const path = join(backupDir, `${id}-${Date.now()}.txt`)
    writeFileSync(path, settings, 'utf8')
    return path
  }

  const state = (): GftState => ({
    accounts: accounts(),
    sourceId,
    targetId,
    busy,
    preview,
    lastBackup: lastBackup(targetId),
    logs
  })
  const push = (): void => {
    getWindow()?.webContents.send(GFT.event, state())
  }
  const log = (level: GftLog['level'], text: string): void => {
    logs = [{ level, text, at: Date.now() }, ...logs].slice(0, MAX_LOGS)
    if (level === 'error') flog.error(text)
    else if (level === 'warn') flog.warn(text)
    else flog.info(text)
    push()
  }

  // Run `fn` with the account's shared hub login (vault entry, never a pasted
  // token). If another script already holds that login it is simply reused;
  // otherwise it is opened for the job and closed right after.
  const withAccount = async <T>(id: string, fn: (c: ApiClient) => Promise<T>): Promise<T> => {
    if (!listEntries().some((e) => e.id === id)) throw new Error('compte introuvable dans le coffre')
    const token = revealEntry(id)
    if (!token) throw new Error('token introuvable dans le coffre')
    const r = await hub.acquire(id, CONSUMER, token)
    try {
      if (!r.ok || !r.client) throw new Error(r.error || 'connexion impossible')
      return await fn(r.client as ApiClient)
    } finally {
      hub.release(id, CONSUMER)
    }
  }
  const readSettings = async (c: ApiClient): Promise<string> => {
    const r = await settingsRoute(c).get()
    return typeof r?.settings === 'string' ? r.settings : ''
  }

  const checkPair = (): { src: string; dst: string } => {
    if (!sourceId || !targetId) throw new Error('choisis un compte source et un compte cible')
    if (sourceId === targetId) throw new Error('la source et la cible doivent être deux comptes différents')
    return { src: sourceId, dst: targetId }
  }

  // Serialize jobs: one preview / transfer / restore at a time.
  const job = async (name: string, fn: () => Promise<void>): Promise<GftState> => {
    if (busy) return state()
    busy = true
    push()
    try {
      await fn()
    } catch (err) {
      log('error', `${name} : ${(err as Error).message}`)
    } finally {
      busy = false
      push()
    }
    return state()
  }

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(GFT.getState, (): GftState => state())
  ipcMain.handle(GFT.setSource, (_e, id: string | null): GftState => {
    if (busy) return state()
    sourceId = id || null
    preview = null
    save()
    push()
    return state()
  })
  ipcMain.handle(GFT.setTarget, (_e, id: string | null): GftState => {
    if (busy) return state()
    targetId = id || null
    preview = null
    save()
    push()
    return state()
  })

  ipcMain.handle(GFT.preview, () =>
    job('aperçu', async () => {
      const { src, dst } = checkPair()
      log('info', `lecture des GIF favoris de ${labelOf(src)} et ${labelOf(dst)}…`)
      const s = await withAccount(src, readSettings)
      const t = await withAccount(dst, readSettings)
      const m = mergeFavoriteGifs(t, s)
      preview = { sourceCount: m.sourceCount, targetCount: m.targetCount, newCount: m.added, at: Date.now() }
      log('ok', `aperçu : ${m.sourceCount} GIF sur la source, ${m.targetCount} sur la cible, ${m.added} à ajouter.`)
    })
  )

  ipcMain.handle(GFT.transfer, () =>
    job('transfert', async () => {
      const { src, dst } = checkPair()
      log('info', `transfert ${labelOf(src)} → ${labelOf(dst)}…`)
      const s = await withAccount(src, readSettings)
      await withAccount(dst, async (c) => {
        // Read the target right before writing so nothing changed in between.
        const t = await readSettings(c)
        const m = mergeFavoriteGifs(t, s)
        preview = { sourceCount: m.sourceCount, targetCount: m.targetCount, newCount: m.added, at: Date.now() }
        if (!m.added) {
          log('ok', `rien à ajouter : la cible a déjà les ${m.sourceCount} GIF de la source.`)
          return
        }
        const backup = writeBackup(dst, t)
        log('info', `sauvegarde des réglages de la cible : ${backup}`)
        await settingsRoute(c).patch({ data: { settings: m.settings } })
        // Re-read to confirm Discord kept them.
        const after = listGifKeys(await readSettings(c)).length
        preview = { sourceCount: m.sourceCount, targetCount: after, newCount: 0, at: Date.now() }
        log('ok', `${m.added} GIF ajoutés à ${labelOf(dst)} (${after} favoris au total).`)
      })
    })
  )

  ipcMain.handle(GFT.restore, () =>
    job('restauration', async () => {
      const dst = targetId
      if (!dst) throw new Error('choisis le compte cible')
      const b = lastBackup(dst)
      if (!b) throw new Error('aucune sauvegarde pour ce compte')
      const settings = readFileSync(b.file, 'utf8').trim()
      listGifKeys(settings) // throws if the file is not a valid blob
      await withAccount(dst, async (c) => {
        await settingsRoute(c).patch({ data: { settings } })
        const after = listGifKeys(await readSettings(c)).length
        preview = null
        log('ok', `sauvegarde du ${new Date(b.at).toLocaleString()} restaurée sur ${labelOf(dst)} (${after} favoris).`)
      })
    })
  )

  ipcMain.handle(GFT.openFolder, async (): Promise<void> => {
    if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true })
    await shell.openPath(backupDir)
  })
  ipcMain.handle(GFT.clearLog, (): GftState => {
    logs = []
    push()
    return state()
  })

  flog.info('module GIF Favorites Transfer prêt')

  return () => {
    ipcMain.removeHandler(GFT.getState)
    ipcMain.removeHandler(GFT.setSource)
    ipcMain.removeHandler(GFT.setTarget)
    ipcMain.removeHandler(GFT.preview)
    ipcMain.removeHandler(GFT.transfer)
    ipcMain.removeHandler(GFT.restore)
    ipcMain.removeHandler(GFT.openFolder)
    ipcMain.removeHandler(GFT.clearLog)
  }
}
