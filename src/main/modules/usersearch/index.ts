import { BrowserWindow, ipcMain } from 'electron'
import { US, type UsAccountRef, type UsLink, type UsResult, type UsState } from '@shared/usersearch'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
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
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'usersearch', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Live result, searching flag and logs kept per account, so several accounts
  // can stay connected and each keep its own last lookup (hub rework, Phase 3).
  const resultByAcct = new Map<string, UsResult | null>()
  const searchingByAcct = new Map<string, boolean>()
  const logsByAcct = new Map<string, UsState['logs']>()
  const logsFor = (id: string | null): UsState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): UsAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): UsState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as UsLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      result: id ? resultByAcct.get(id) ?? null : null,
      searching: id ? searchingByAcct.get(id) === true : false,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(US.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (UserSearchDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('result', (r) => {
      resultByAcct.set(id, r)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'usersearch',
    nameKey: 'mod.usersearch.name',
    store,
    createDriver,
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(US.getState, (): UsState => state())
  ipcMain.handle(US.setAccount, (_e, id: string | null): UsState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(US.connect, async (): Promise<UsState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(US.disconnect, (): UsState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(US.search, async (_e, userId: string) => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (!id || !d) return { ok: false, error: 'compte-hors-ligne' }
    searchingByAcct.set(id, true)
    push()
    const r = await d.search(String(userId))
    searchingByAcct.set(id, false)
    push()
    return r
  })
  ipcMain.handle(US.clearLog, (): UsState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Global User Search prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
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
