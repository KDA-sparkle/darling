import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { FP, type FpAccountRef, type FpLink, type FpLog, type FpState } from '@shared/fakepings'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import FakePingsDriver from './fake.js'

const flog = moduleLog('fakepings')
const MAX_LOGS = 60

interface StatusEvent {
  link: FpLink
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
  send(channelId: string, amount: number): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupFakePings(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'fakepings')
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

  const driver = new (FakePingsDriver as unknown as { new (): DriverLike })()

  let link: FpLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: FpLog[] = []

  const accounts = (): FpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): FpState => ({ link, tag, error, accountId, accounts: accounts(), logs })

  const push = (): void => {
    getWindow()?.webContents.send(FP.event, state())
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
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  const consumer = makeConsumer({
    id: 'fakepings',
    nameKey: 'mod.fakepings.name',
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
  ipcMain.handle(FP.getState, (): FpState => state())
  ipcMain.handle(FP.setAccount, (_e, id: string | null): FpState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(FP.connect, async (): Promise<FpState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(FP.disconnect, (): FpState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(FP.send, (_e, channelId: string, amount: number) => driver.send(String(channelId), amount))
  ipcMain.handle(FP.clearLog, (): FpState => {
    logs = []
    return state()
  })

  flog.info('module Fake Pings prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(FP.getState)
    ipcMain.removeHandler(FP.setAccount)
    ipcMain.removeHandler(FP.connect)
    ipcMain.removeHandler(FP.disconnect)
    ipcMain.removeHandler(FP.send)
    ipcMain.removeHandler(FP.clearLog)
  }
}
