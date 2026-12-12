import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AF, type AfAccountRef, type AfLink, type AfLog, type AfState } from '@shared/autofriend'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import AutoFriendDriver from './friend.js'

const flog = moduleLog('autofriend')
const MAX_LOGS = 80

interface StatusEvent {
  link: AfLink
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
  setEnabled(on: boolean): void
  setMessage(m: string): void
  disconnect(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'accepted', cb: (a: { user: string }) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupAutoFriend(getWindow: () => BrowserWindow | null): () => void {
  const dir = join(app.getPath('userData'), 'autofriend')
  const file = join(dir, 'config.json')

  let accountId: string | null = null
  let enabled = false
  let message = 'Salut ! Merci pour l’ajout 👋'
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof raw.accountId === 'string') accountId = raw.accountId
      if (typeof raw.enabled === 'boolean') enabled = raw.enabled
      if (typeof raw.message === 'string') message = raw.message
    }
  } catch (err) {
    flog.warn(`config illisible : ${(err as Error).message}`)
  }
  const save = (): void => {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(file, JSON.stringify({ accountId, enabled, message }, null, 2), 'utf8')
    } catch (err) {
      flog.error(`sauvegarde échouée : ${(err as Error).message}`)
    }
  }

  const driver = new (AutoFriendDriver as unknown as { new (): DriverLike })()
  driver.setMessage(message)

  let link: AfLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let accepted = 0
  let logs: AfLog[] = []

  const accounts = (): AfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AfState => ({
    link,
    tag,
    error,
    accountId,
    accounts: accounts(),
    enabled,
    message,
    accepted,
    logs
  })

  const push = (): void => {
    getWindow()?.webContents.send(AF.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('accepted', () => {
    accepted += 1
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    if (l.level === 'error') flog.error(l.text)
    else if (l.level === 'warn') flog.warn(l.text)
    else flog.info(l.text)
    push()
  })

  // Shared connection: acquire / release the account's single selfbot login
  // through the hub, and appear as an on/off script in the Selfbot panel.
  const consumer = makeConsumer({
    id: 'autofriend',
    nameKey: 'mod.autofriend.name',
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
    },
    // Panel toggle on = connect AND start accepting; off = stop + disconnect.
    onActiveChange: (on) => {
      enabled = on
      save()
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AF.getState, (): AfState => state())
  ipcMain.handle(AF.setAccount, (_e, id: string | null): AfState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(AF.connect, async (): Promise<AfState> => {
    await consumer.connect()
    driver.setEnabled(enabled)
    return state()
  })
  ipcMain.handle(AF.disconnect, (): AfState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AF.setEnabled, (_e, on: boolean): AfState => {
    enabled = !!on
    save()
    driver.setEnabled(enabled)
    push()
    return state()
  })
  ipcMain.handle(AF.setMessage, (_e, m: string): AfState => {
    message = String(m || '')
    save()
    driver.setMessage(message)
    push()
    return state()
  })
  ipcMain.handle(AF.clearLog, (): AfState => {
    logs = []
    accepted = 0
    return state()
  })

  flog.info('module Auto-accept amis prêt')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(AF.getState)
    ipcMain.removeHandler(AF.setAccount)
    ipcMain.removeHandler(AF.connect)
    ipcMain.removeHandler(AF.disconnect)
    ipcMain.removeHandler(AF.setEnabled)
    ipcMain.removeHandler(AF.setMessage)
    ipcMain.removeHandler(AF.clearLog)
  }
}
