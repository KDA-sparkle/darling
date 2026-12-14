import { BrowserWindow, ipcMain } from 'electron'
import { CV, type CvAccountRef, type CvLink, type CvResult, type CvState } from '@shared/checkvc'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import CheckVcDriver from './vc.js'

const flog = moduleLog('checkvc')
const MAX_LOGS = 60

interface StatusEvent {
  link: CvLink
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
  check(userId: string): Promise<{ ok: boolean; error?: string; result?: CvResult }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupCheckVc(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'checkvc', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Live result, checking flag and logs kept per account (hub rework, Phase 3).
  const resultByAcct = new Map<string, CvResult | null>()
  const checkingByAcct = new Map<string, boolean>()
  const logsByAcct = new Map<string, CvState['logs']>()
  const logsFor = (id: string | null): CvState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): CvAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): CvState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as CvLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      result: id ? resultByAcct.get(id) ?? null : null,
      checking: id ? checkingByAcct.get(id) === true : false,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(CV.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (CheckVcDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'checkvc',
    nameKey: 'mod.checkvc.name',
    store,
    createDriver,
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(CV.getState, (): CvState => state())
  ipcMain.handle(CV.setAccount, (_e, id: string | null): CvState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(CV.connect, async (): Promise<CvState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(CV.disconnect, (): CvState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(CV.check, async (_e, userId: string) => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (!id || !d) return { ok: false, error: 'compte-hors-ligne' }
    checkingByAcct.set(id, true)
    push()
    const r = await d.check(String(userId))
    checkingByAcct.set(id, false)
    if (r.ok && r.result) resultByAcct.set(id, r.result)
    push()
    return { ok: r.ok, error: r.error }
  })
  ipcMain.handle(CV.clearLog, (): CvState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Check VC prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CV.getState)
    ipcMain.removeHandler(CV.setAccount)
    ipcMain.removeHandler(CV.connect)
    ipcMain.removeHandler(CV.disconnect)
    ipcMain.removeHandler(CV.check)
    ipcMain.removeHandler(CV.clearLog)
  }
}
