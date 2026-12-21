import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DC, type DcAccountRef, type DcAction, type DcEntry, type DcLink, type DcLog, type DcState } from '@shared/dmcloser'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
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

  // Live counter + logs, per account in memory (reset on restart).
  const closed = new Map<string, number>()
  const logsByAcct = new Map<string, DcLog[]>()
  const logsFor = (id: string | null): DcLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const currentId = (): string | null => store.getCurrentAccountId()
  const accounts = (): DcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    const st = multi.statusFor(id)
    return {
      link: st.link as DcLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      enabled: store.getEnabled(id),
      action: s.action,
      entries: s.entries,
      closed: id ? closed.get(id) ?? 0 : 0,
      logs: logsFor(id)
    }
  }

  const send = (): void => {
    getWindow()?.webContents.send(DC.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) send()
  }

  const applyIds = (id: string | null): void => {
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setIds(store.getConfig(id).entries.map((x) => x.id))
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (DmCloserDriver as unknown as { new (): DriverLike })()
    driver.on('closed', () => {
      closed.set(id, (closed.get(id) ?? 0) + 1)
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
    id: 'dmcloser',
    nameKey: 'mod.dmcloser.name',
    store,
    createDriver,
    onAttach: (id, driver) => {
      const s = store.getConfig(id)
      ;(driver as DriverLike).setAction(s.action)
      ;(driver as DriverLike).setIds(s.entries.map((e) => e.id))
    },
    onActiveChange: (_id, driver, on) => (driver as DriverLike).setEnabled(on),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    },
    getActivity: (id) => ({ count: closed.get(id) ?? 0, labelKey: 'sbact.closed' })
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(DC.getState, (): DcState => state())
  ipcMain.handle(DC.setAccount, (_e, id: string | null): DcState => {
    store.setCurrentAccountId(id || null)
    send()
    return state()
  })
  ipcMain.handle(DC.connect, async (): Promise<DcState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(DC.disconnect, (): DcState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(DC.setEnabled, async (_e, on: boolean): Promise<DcState> => {
    await multi.setEnabledFor(currentId(), !!on)
    return state()
  })
  ipcMain.handle(DC.setAction, (_e, a: DcAction): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, action: a === 'block' ? 'block' : 'close' })
    const d = multi.driverFor(id) as DriverLike | null
    if (d) d.setAction(store.getConfig(id).action)
    send()
    return state()
  })
  ipcMain.handle(DC.addEntry, async (_e, userId: string): Promise<DcState> => {
    const gid = String(userId || '').trim()
    const id = currentId()
    const s = store.getConfig(id)
    if (gid && /^[0-9]{15,20}$/.test(gid) && !s.entries.some((x) => x.id === gid)) {
      const d = multi.driverFor(id) as DriverLike | null
      const username = d ? await d.resolveName(gid) : ''
      store.setConfig(id, { ...s, entries: [...s.entries, { id: gid, username }] })
      applyIds(id)
      send()
    }
    return state()
  })
  ipcMain.handle(DC.removeEntry, (_e, userId: string): DcState => {
    const id = currentId()
    const s = store.getConfig(id)
    store.setConfig(id, { ...s, entries: s.entries.filter((x) => x.id !== String(userId)) })
    applyIds(id)
    send()
    return state()
  })
  ipcMain.handle(DC.closeNow, async (_e, userId: string): Promise<DcState> => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (d) await d.apply(String(userId), null)
    return state()
  })
  ipcMain.handle(DC.clearLog, (): DcState => {
    const id = currentId()
    logsByAcct.set(id ?? '', [])
    if (id) closed.set(id, 0)
    send()
    return state()
  })

  flog.info('module Auto DM Closer prêt (multi-comptes)')

  // ---- Remote settings (phone): scalar options and plain string lists.
  sbSettings.register('dmcloser', {
    fields: () => [
      { kind: 'select', key: 'action', label: 'Action', labelEn: 'Action', options: [{ value: 'close', label: 'Fermer le MP', labelEn: 'Close the DM' }, { value: 'block', label: 'Bloquer l’utilisateur', labelEn: 'Block the user' }] },
      { kind: 'list', key: 'userIds', label: 'Personnes visées (ID)', labelEn: 'Targeted people (ID)', itemMax: 20, maxItems: 500, placeholder: 'ID de l’utilisateur' }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { action: c.action, userIds: c.entries.map((e) => e.id) }
    },
    setValue: (accountId, key, value) => {
      if (key === 'userIds') {
        if (!Array.isArray(value)) return
        const s = store.getConfig(accountId)
        // Keep the known usernames; the store's sanitize drops invalid ids.
        const entries = value.map((id) => s.entries.find((e) => e.id === id) ?? { id, username: null })
        store.setConfig(accountId, { ...s, entries })
        ;(multi.driverFor(accountId) as DriverLike | null)?.setIds(store.getConfig(accountId).entries.map((e) => e.id))
        sendIfSelected(accountId)
        return
      }
      store.setConfig(accountId, { ...store.getConfig(accountId), action: value === 'block' ? 'block' : 'close' })
      ;(multi.driverFor(accountId) as DriverLike | null)?.setAction(store.getConfig(accountId).action)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('dmcloser')
    try {
      multi.dispose()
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
