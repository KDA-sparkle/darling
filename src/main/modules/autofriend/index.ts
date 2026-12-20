import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AF, type AfAccountRef, type AfLink, type AfLog, type AfState } from '@shared/autofriend'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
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

  // Live counter + logs, per account in memory (reset on restart).
  const accepted = new Map<string, number>()
  const logsByAcct = new Map<string, AfLog[]>()
  const logsFor = (id: string | null): AfLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): AfAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): AfState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as AfLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      message: store.getConfig(id).message,
      accepted: id ? accepted.get(id) ?? 0 : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(AF.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (AutoFriendDriver as unknown as { new (): DriverLike })()
    driver.on('accepted', () => {
      accepted.set(id, (accepted.get(id) ?? 0) + 1)
      sendIfSelected(id)
      multi.refresh()
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Stored>({
    id: 'autofriend',
    nameKey: 'mod.autofriend.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setMessage(store.getConfig(id).message),
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: accepted.get(id) ?? 0, labelKey: 'sbact.accepted' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(AF.getState, (): AfState => state())
  ipcMain.handle(AF.setAccount, (_e, id: string | null): AfState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(AF.connect, async (): Promise<AfState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(AF.disconnect, (): AfState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(AF.setEnabled, async (_e, on: boolean): Promise<AfState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(AF.setMessage, (_e, m: string): AfState => {
    const id = currentId()
    store.setConfig(id, { message: String(m || '') })
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setMessage(store.getConfig(id).message)
    send()
    return state()
  })
  ipcMain.handle(AF.clearLog, (): AfState => {
    const id = currentId()
    logsByAcct.set(id ?? '', [])
    if (id) accepted.set(id, 0)
    send()
    return state()
  })

  flog.info('module Auto-accept amis prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('autofriend', {
    fields: () => [
      { kind: 'text', key: 'message', label: 'Message envoyé aux nouveaux amis', labelEn: 'Message sent to new friends', max: 2000 }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { message: c.message }
    },
    setValue: (accountId, key, value) => {
      store.setConfig(accountId, { message: String(value) })
      ;(multi.driverFor(accountId) as DriverLike | null)?.setMessage(store.getConfig(accountId).message)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('autofriend')
    try {
      multi.dispose()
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
