import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  PR,
  PR_DEFAULT_CONFIG,
  type PrAccountRef,
  type PrConfig,
  type PrLink,
  type PrLog,
  type PrState
} from '@shared/richpresence'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import PresenceDriver from './presence.js'

const flog = moduleLog('richpresence')
const MAX_LOGS = 60

interface StatusEvent {
  link: PrLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  connect(
    id: string,
    token: string,
    config: PrConfig
  ): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  apply(config: PrConfig): Promise<void>
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupRichPresence(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'richpresence')
  const file = join(dir, 'config.json')

  let config: PrConfig = { ...PR_DEFAULT_CONFIG }
  try {
    if (existsSync(file)) {
      config = { ...PR_DEFAULT_CONFIG, ...JSON.parse(readFileSync(file, 'utf8')) }
    }
  } catch (err) {
    flog.warn(`config illisible, valeurs par défaut : ${(err as Error).message}`)
  }

  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify(config, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde config échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (PresenceDriver as unknown as { new (): DriverLike })()

  let link: PrLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: PrLog[] = []

  const accounts = (): PrAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): PrState => ({
    encryptionOk: true,
    link,
    tag,
    error,
    config,
    accounts: accounts(),
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(PR.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    // Mirror the connection lifecycle to the file log so it can be diagnosed
    // after the fact (the in-app console is cleared when the window closes).
    if (s.link === 'online') flog.info(`présence en ligne : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`présence en erreur : ${s.error ?? '?'}`)
    else if (s.link === 'connecting') flog.info('connexion de la présence en cours')
    else if (s.link === 'offline') flog.info('présence hors ligne')
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const start = async (): Promise<void> => {
    if (!config.accountId) {
      error = 'aucun-compte'
      link = 'error'
      flog.warn('démarrage impossible : aucun compte choisi')
      push()
      return
    }
    if (!listEntries().some((e) => e.id === config.accountId)) {
      error = 'compte-introuvable'
      link = 'error'
      flog.warn('démarrage impossible : le compte choisi n’est plus dans le coffre')
      push()
      return
    }
    const token = revealEntry(config.accountId)
    if (!token) {
      error = 'token-introuvable'
      link = 'error'
      flog.warn('démarrage impossible : token introuvable dans le coffre')
      push()
      return
    }
    link = 'connecting'
    error = null
    push()
    await driver.connect(config.accountId, token, config)
  }

  // ---- auto-start on launch when enabled ------------------------------------
  if (config.enabled && config.accountId) {
    flog.info('auto-démarrage de la présence au lancement')
    void start()
  }

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(PR.getState, (): PrState => state())

  ipcMain.handle(PR.setConfig, async (_e, patch: Partial<PrConfig>): Promise<PrState> => {
    const wasEnabled = config.enabled
    config = { ...config, ...patch }
    save()
    // The "activé" toggle is a real on/off switch, not just an auto-start flag.
    if ('enabled' in patch && patch.enabled !== wasEnabled) {
      if (config.enabled) {
        flog.info('présence activée via l’interrupteur, démarrage')
        if (!driver.isOnline()) await start()
      } else {
        driver.disconnect()
        flog.info('présence désactivée via l’interrupteur')
      }
    } else if (driver.isOnline()) {
      // Live-apply field edits (name, type, url…) without reconnecting.
      await driver.apply(config)
    }
    return state()
  })

  ipcMain.handle(PR.start, async (): Promise<PrState> => {
    await start()
    return state()
  })

  ipcMain.handle(PR.stop, (): PrState => {
    driver.disconnect()
    return state()
  })

  ipcMain.handle(PR.clearLogs, (): PrState => {
    logs = []
    return state()
  })

  flog.info(
    `module Présence prêt, ${config.enabled ? 'activé' : 'désactivé'}${
      config.accountId ? '' : ' (aucun compte)'
    }`
  )

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    save()
    ipcMain.removeHandler(PR.getState)
    ipcMain.removeHandler(PR.setConfig)
    ipcMain.removeHandler(PR.start)
    ipcMain.removeHandler(PR.stop)
    ipcMain.removeHandler(PR.clearLogs)
  }
}
