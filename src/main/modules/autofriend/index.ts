import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AF, type AfAccountRef, type AfLink, type AfLog, type AfState } from '@shared/autofriend'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import AutoFriendDriver from './friend.js'

const flog = moduleLog('autofriend')
const MAX_LOGS = 80
const DEFAULT_MESSAGE = 'Salut ! Merci pour l’ajout 👋'

// Per account this module keeps a welcome message (the on/off flag is the
// store's `enabled`). No shared config object, so we wrap it locally and store
// it per account (hub rework, Option B).
interface Stored {
  message: string
}
const DEFAULTS: Stored = { message: DEFAULT_MESSAGE }

function sanitize(s: Stored): Stored {
  return { message: typeof s.message === 'string' ? s.message.slice(0, 2000) : DEFAULT_MESSAGE }
}

// Convert the old flat file `{ accountId, enabled, message }` into the
// per-account store shape before the store loads it.
function premigrate(): void {
  const dir = join(app.getPath('userData'), 'autofriend')
  const file = join(dir, 'config.json')
  try {
    if (!existsSync(file)) return
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object') return
    if (raw.accounts && typeof raw.accounts === 'object') return // already new shape
    const id = typeof raw.accountId === 'string' ? raw.accountId : null
    const stored = sanitize({ message: typeof raw.message === 'string' ? raw.message : DEFAULT_MESSAGE })
    const next = {
      accountId: id,
      accounts: id ? { [id]: { enabled: raw.enabled === true, config: stored } } : {}
    }
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
    flog.info('config migrée vers le format par compte')
  } catch (err) {
    flog.warn(`pré-migration config : ${(err as Error).message}`)
  }
}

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
  premigrate()
  const store = createPerAccountStore<Stored>({
    module: 'autofriend',
    defaults: { ...DEFAULTS },
    sanitize
  })

  // Live counter, per account in memory (reset on restart).
  const accepted = new Map<string, number>()

  const driver = new (AutoFriendDriver as unknown as { new (): DriverLike })()

  let link: AfLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: AfLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): AfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    const id = currentId()
    driver.setMessage(store.getConfig(id).message)
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  const state = (): AfState => {
    const id = currentId()
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      message: store.getConfig(id).message,
      accepted: id ? accepted.get(id) ?? 0 : 0,
      logs
    }
  }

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
    const id = currentId()
    if (id) accepted.set(id, (accepted.get(id) ?? 0) + 1)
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
    getActivity: () => ({ count: accepted.get(currentId() ?? '') ?? 0, labelKey: 'sbact.accepted' }),
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
      applyToDriver()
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
      store.setEnabled(currentId(), on)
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
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(AF.disconnect, (): AfState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(AF.setEnabled, (_e, on: boolean): AfState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(AF.setMessage, (_e, m: string): AfState => {
    const id = currentId()
    store.setConfig(id, { message: String(m || '') })
    driver.setMessage(store.getConfig(id).message)
    push()
    return state()
  })
  ipcMain.handle(AF.clearLog, (): AfState => {
    logs = []
    const id = currentId()
    if (id) accepted.set(id, 0)
    return state()
  })

  flog.info('module Auto-accept amis prêt (config par compte)')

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
