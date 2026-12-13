import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DC, type DcAccountRef, type DcAction, type DcEntry, type DcLink, type DcLog, type DcState } from '@shared/dmcloser'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import DmCloserDriver from './closer.js'

const flog = moduleLog('dmcloser')
const MAX_LOGS = 80

// Per account this module keeps an action + an entry list (the on/off flag is
// the store's `enabled`). The shared types have no single config object, so we
// wrap both in a local type stored per account (hub rework, Option B).
interface Stored {
  action: DcAction
  entries: DcEntry[]
}

const DEFAULTS: Stored = { action: 'close', entries: [] }

function cleanEntries(arr: unknown): DcEntry[] {
  if (!Array.isArray(arr)) return []
  const out: DcEntry[] = []
  for (const raw of arr) {
    const e = (raw || {}) as DcEntry
    const id = String(e.id ?? '').trim()
    if (/^\d{15,20}$/.test(id) && !out.some((x) => x.id === id)) {
      out.push({ id, username: typeof e.username === 'string' ? e.username : null })
    }
  }
  return out.slice(0, 500)
}

function sanitize(s: Stored): Stored {
  return { action: s.action === 'block' ? 'block' : 'close', entries: cleanEntries(s.entries) }
}

// Convert the old flat file `{ accountId, enabled, action, entries }` into the
// per-account store shape before the store loads it (the generic migration only
// understands `{ accountId, enabled, config }` and would drop action/entries).
function premigrate(): void {
  const dir = join(app.getPath('userData'), 'dmcloser')
  const file = join(dir, 'config.json')
  try {
    if (!existsSync(file)) return
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object') return
    if (raw.accounts && typeof raw.accounts === 'object') return // already new shape
    const id = typeof raw.accountId === 'string' ? raw.accountId : null
    const stored = sanitize({ action: raw.action, entries: raw.entries })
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
  link: DcLink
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
  setAction(action: DcAction): void
  setIds(ids: string[]): void
  resolveName(id: string): Promise<string | null>
  apply(userId: string, channel: null): Promise<boolean>
  disconnect(): void
  isOnline(): boolean
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'closed', cb: (c: { userId: string }) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupDmCloser(getWindow: () => BrowserWindow | null): () => void {
  premigrate()
  const store = createPerAccountStore<Stored>({
    module: 'dmcloser',
    defaults: { ...DEFAULTS },
    sanitize
  })

  // Live counter, per account in memory (reset on restart).
  const closed = new Map<string, number>()

  const driver = new (DmCloserDriver as unknown as { new (): DriverLike })()

  let link: DcLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let logs: DcLog[] = []

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): DcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const applyToDriver = (): void => {
    const id = currentId()
    const s = store.getConfig(id)
    driver.setAction(s.action)
    driver.setIds(s.entries.map((e) => e.id))
    driver.setEnabled(store.getEnabled(id))
  }
  applyToDriver()

  const state = (): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    return {
      link,
      tag,
      error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      action: s.action,
      entries: s.entries,
      closed: id ? closed.get(id) ?? 0 : 0,
      logs
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(DC.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('closed', () => {
    const id = currentId()
    if (id) closed.set(id, (closed.get(id) ?? 0) + 1)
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
    id: 'dmcloser',
    nameKey: 'mod.dmcloser.name',
    getActivity: () => ({ count: closed.get(currentId() ?? '') ?? 0, labelKey: 'sbact.closed' }),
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
    // Panel toggle on = connect AND start closing; off = stop + disconnect.
    onActiveChange: (on) => {
      store.setEnabled(currentId(), on)
      driver.setEnabled(on)
      push()
    }
  })

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(DC.getState, (): DcState => state())
  ipcMain.handle(DC.setAccount, (_e, id: string | null): DcState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(DC.connect, async (): Promise<DcState> => {
    await consumer.connect()
    driver.setEnabled(store.getEnabled(currentId()))
    return state()
  })
  ipcMain.handle(DC.disconnect, (): DcState => {
    consumer.disconnect()
    return state()
  })
  ipcMain.handle(DC.setEnabled, (_e, on: boolean): DcState => {
    store.setEnabled(currentId(), !!on)
    driver.setEnabled(!!on)
    push()
    return state()
  })
  ipcMain.handle(DC.setAction, (_e, a: DcAction): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, action: a === 'block' ? 'block' : 'close' })
    driver.setAction(store.getConfig(id).action)
    push()
    return state()
  })
  ipcMain.handle(DC.addEntry, async (_e, userId: string): Promise<DcState> => {
    const gid = String(userId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    if (gid && /^[0-9]{15,20}$/.test(gid) && !s.entries.some((x) => x.id === gid)) {
      const username = await driver.resolveName(gid)
      store.setConfig(id, { ...s, entries: [...s.entries, { id: gid, username }] })
      driver.setIds(store.getConfig(id).entries.map((x) => x.id))
      push()
    }
    return state()
  })
  ipcMain.handle(DC.removeEntry, (_e, userId: string): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, entries: s.entries.filter((x) => x.id !== String(userId)) })
    driver.setIds(store.getConfig(id).entries.map((x) => x.id))
    push()
    return state()
  })
  ipcMain.handle(DC.closeNow, async (_e, userId: string): Promise<DcState> => {
    await driver.apply(String(userId), null)
    return state()
  })
  ipcMain.handle(DC.clearLog, (): DcState => {
    logs = []
    const id = currentId()
    if (id) closed.set(id, 0)
    return state()
  })

  flog.info('module Auto DM Closer prêt (config par compte)')

  return () => {
    try {
      consumer.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DC.getState)
    ipcMain.removeHandler(DC.setAccount)
    ipcMain.removeHandler(DC.connect)
    ipcMain.removeHandler(DC.disconnect)
    ipcMain.removeHandler(DC.setEnabled)
    ipcMain.removeHandler(DC.setAction)
    ipcMain.removeHandler(DC.addEntry)
    ipcMain.removeHandler(DC.removeEntry)
    ipcMain.removeHandler(DC.closeNow)
    ipcMain.removeHandler(DC.clearLog)
  }
}
