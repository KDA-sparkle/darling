import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { US, type UsAccountRef, type UsLink, type UsResult, type UsState } from '@shared/usersearch'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import UserSearchDriver from './search.js'

const flog = moduleLog('usersearch')
const MAX_LOGS = 60

interface StatusEvent {
  link: UsLink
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
  search(userId: string): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'result', cb: (r: UsResult) => void): void
}

export function setupUserSearch(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'usersearch')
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

  const driver = new (UserSearchDriver as unknown as { new (): DriverLike })()

  let link: UsLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let result: UsResult | null = null
  let searching = false
  let logs: UsState['logs'] = []

  const accounts = (): UsAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UsState => ({ link, tag, error, accountId, accounts: accounts(), result, searching, logs })

  const push = (): void => {
    getWindow()?.webContents.send(US.event, state())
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
  driver.on('result', (r) => {
    result = r
    push()
  })

  const consumer = makeConsumer({
    id: 'usersearch',
    nameKey: 'mod.usersearch.name',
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

  ipcMain.handle(US.getState, (): UsState => state())
  ipcMain.handle(US.setAccount, (_e, id: string | null): UsState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(US.connect, async (): Promise<UsState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(US.disconnect, (): UsState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(US.search, async (_e, userId: string) => {
    searching = true
    push()
    const r = await driver.search(String(userId))
    searching = false
    push()
    return r
  })
  ipcMain.handle(US.clearLog, (): UsState => {
    logs = []
    return state()
  })

  flog.info('module Global User Search prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(US.getState)
    ipcMain.removeHandler(US.setAccount)
    ipcMain.removeHandler(US.connect)
    ipcMain.removeHandler(US.disconnect)
    ipcMain.removeHandler(US.search)
    ipcMain.removeHandler(US.clearLog)
  }
}
