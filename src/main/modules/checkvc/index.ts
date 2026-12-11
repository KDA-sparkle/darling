import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CV, type CvAccountRef, type CvLink, type CvResult, type CvState } from '@shared/checkvc'
import { listEntries, revealEntry } from '../../vault'
import { moduleLog } from '../../logging'
import CheckVcDriver from './vc.js'

const flog = moduleLog('checkvc')
const MAX_LOGS = 60

interface StatusEvent {
  link: CvLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  connect(token: string): Promise<{ ok: boolean; tag?: string | null; error?: string }>
  disconnect(): void
  check(userId: string): Promise<{ ok: boolean; error?: string; result?: CvResult }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupCheckVc(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'checkvc')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (CheckVcDriver as unknown as { new (): DriverLike })()

  let link: CvLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let result: CvResult | null = null
  let checking = false
  let logs: CvState['logs'] = []

  const accounts = (): CvAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): CvState => ({ link, tag, error, accountId, accounts: accounts(), result, checking, logs })

  const push = (): void => {
    getWindow()?.webContents.send(CV.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })

  const connect = async (): Promise<void> => {
    if (!accountId || !listEntries().some((e) => e.id === accountId)) {
      error = 'aucun-compte'
      link = 'error'
      push()
      return
    }
    const token = revealEntry(accountId)
    if (!token) {
      error = 'token-introuvable'
      link = 'error'
      push()
      return
    }
    link = 'connecting'
    error = null
    push()
    await driver.connect(token)
  }

  ipcMain.handle(CV.getState, (): CvState => state())
  ipcMain.handle(CV.setAccount, (_e, id: string | null): CvState => {
    accountId = id || null
    save()
    return state()
  })
  ipcMain.handle(CV.connect, async (): Promise<CvState> => {
    await connect()
    return state()
  })
  ipcMain.handle(CV.disconnect, (): CvState => {
    driver.disconnect()
    return state()
  })
  ipcMain.handle(CV.check, async (_e, userId: string) => {
    checking = true
    push()
    const r = await driver.check(String(userId))
    checking = false
    if (r.ok && r.result) result = r.result
    push()
    return { ok: r.ok, error: r.error }
  })
  ipcMain.handle(CV.clearLog, (): CvState => {
    logs = []
    return state()
  })

  flog.info('module Check VC prêt')

  return () => {
    try {
      driver.disconnect()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CV.getState)
    ipcMain.removeHandler(CV.setAccount)
    ipcMain.removeHandler(CV.connect)
    ipcMain.removeHandler(CV.disconnect)
    ipcMain.removeHandler(CV.check)
    ipcMain.removeHandler(CV.clearLog)
  }
}
