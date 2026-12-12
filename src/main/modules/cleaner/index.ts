import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { CL, clEmptyProgress, type ClAccountRef, type ClLink, type ClLog, type ClProgress, type ClState, type ClTask } from '@shared/cleaner'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import CleanerDriver from './clean.js'

const flog = moduleLog('cleaner')
const MAX_LOGS = 80

interface StatusEvent {
  link: ClLink
  tag: string | null
  error: string | null
}
interface ProgressEvent {
  task: ClTask
  running: boolean
  done: number
  failed: number
  total: number
  note: string
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  run(task: ClTask): Promise<void>
  stop(task: ClTask): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'progress', cb: (p: ProgressEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupCleaner(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'cleaner')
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

  const driver = new (CleanerDriver as unknown as { new (): DriverLike })()

  let link: ClLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let progress: Record<ClTask, ClProgress> = clEmptyProgress()
  let logs: ClLog[] = []

  const accounts = (): ClAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ClState => ({ link, tag, error, accountId, accounts: accounts(), progress, logs })

  const push = (): void => {
    getWindow()?.webContents.send(CL.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('progress', (p) => {
    progress = {
      ...progress,
      [p.task]: { running: p.running, done: p.done, failed: p.failed, total: p.total, note: p.note }
    }
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'cleaner',
    nameKey: 'mod.cleaner.name',
    driver,
    getAccountId: () => accountId,
    setAccountId: (id) => {
      accountId = id
      save()
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(CL.getState, (): ClState => state())
  ipcMain.handle(CL.setAccount, (_e, id: string | null): ClState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(CL.connect, async (): Promise<ClState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(CL.disconnect, (): ClState => {
    consumer.disconnect()
    progress = clEmptyProgress()
    return state()
  })
  ipcMain.handle(CL.run, (_e, task: ClTask): ClState => {
    void driver.run(task)
    return state()
  })
  ipcMain.handle(CL.stop, (_e, task: ClTask): ClState => {
    driver.stop(task)
    return state()
  })
  ipcMain.handle(CL.clearLog, (): ClState => {
    logs = []
    return state()
  })

  flog.info('module Account Cleaner prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CL.getState)
    ipcMain.removeHandler(CL.setAccount)
    ipcMain.removeHandler(CL.connect)
    ipcMain.removeHandler(CL.disconnect)
    ipcMain.removeHandler(CL.run)
    ipcMain.removeHandler(CL.stop)
    ipcMain.removeHandler(CL.clearLog)
  }
}
