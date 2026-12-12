import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { TYP, type TypAccountRef, type TypLink, type TypRun, type TypState } from '@shared/typingsim'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import TypingSimDriver from './type.js'

const flog = moduleLog('typingsim')
const MAX_LOGS = 60

const IDLE_RUN: TypRun = { running: false, channelId: null, channelName: null, forever: false, endsAt: null }

interface StatusEvent {
  link: TypLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  start(channelId: string, seconds: number): Promise<{ ok: boolean; error?: string }>
  stop(silent?: boolean): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'run', cb: (r: TypRun) => void): void
}

export function setupTypingSim(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'typingsim')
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

  const driver = new (TypingSimDriver as unknown as { new (): DriverLike })()

  let link: TypLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let run: TypRun = { ...IDLE_RUN }
  let logs: TypState['logs'] = []

  const accounts = (): TypAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TypState => ({ link, tag, error, accountId, accounts: accounts(), run, logs })

  const push = (): void => {
    getWindow()?.webContents.send(TYP.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'offline') run = { ...IDLE_RUN }
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('run', (r) => {
    run = r
    push()
  })

  const consumer = makeConsumer({
    id: 'typingsim',
    nameKey: 'mod.typingsim.name',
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

  ipcMain.handle(TYP.getState, (): TypState => state())
  ipcMain.handle(TYP.setAccount, (_e, id: string | null): TypState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(TYP.connect, async (): Promise<TypState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(TYP.disconnect, (): TypState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(TYP.start, async (_e, channelId: string, seconds: number) =>
    driver.start(String(channelId || ''), Number(seconds) || 0)
  )
  ipcMain.handle(TYP.stop, (): TypState => {
    driver.stop()
    return state()
  })
  ipcMain.handle(TYP.clearLog, (): TypState => {
    logs = []
    return state()
  })

  flog.info('module Typing Simulator prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TYP.getState)
    ipcMain.removeHandler(TYP.setAccount)
    ipcMain.removeHandler(TYP.connect)
    ipcMain.removeHandler(TYP.disconnect)
    ipcMain.removeHandler(TYP.start)
    ipcMain.removeHandler(TYP.stop)
    ipcMain.removeHandler(TYP.clearLog)
  }
}
