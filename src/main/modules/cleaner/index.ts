import { BrowserWindow, ipcMain } from 'electron'
import { CL, clEmptyProgress, type ClAccountRef, type ClLink, type ClLog, type ClProgress, type ClState, type ClTask } from '@shared/cleaner'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import CleanerDriver from './clean.js'

const flog = moduleLog('cleaner')
const MAX_LOGS = 80

interface StatusEvent {
  link: ClLink
  tag: string | null
  error: string | null
}
interface ProgressEvent {
  task: ClTask
  running: boolean
  done: number
  failed: number
  total: number
  note: string
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  run(task: ClTask): Promise<void>
  stop(task: ClTask): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'progress', cb: (p: ProgressEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupCleaner(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'cleaner', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Per-task progress and logs kept per account, so several accounts can clean
  // at once (hub rework, Phase 3).
  const progressByAcct = new Map<string, Record<ClTask, ClProgress>>()
  const progressFor = (id: string | null): Record<ClTask, ClProgress> => {
    if (!id) return clEmptyProgress()
    let p = progressByAcct.get(id)
    if (!p) {
      p = clEmptyProgress()
      progressByAcct.set(id, p)
    }
    return p
  }
  const logsByAcct = new Map<string, ClLog[]>()
  const logsFor = (id: string | null): ClLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): ClAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): ClState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as ClLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      progress: progressFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(CL.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (CleanerDriver as unknown as { new (): DriverLike })()
    driver.on('progress', (p) => {
      progressByAcct.set(id, {
        ...progressFor(id),
        [p.task]: { running: p.running, done: p.done, failed: p.failed, total: p.total, note: p.note }
      })
      sendIfSelected(id)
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

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'cleaner',
    nameKey: 'mod.cleaner.name',
    store,
    createDriver,
    onDispose: (id) => progressByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(CL.getState, (): ClState => state())
  ipcMain.handle(CL.setAccount, (_e, id: string | null): ClState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(CL.connect, async (): Promise<ClState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(CL.disconnect, (): ClState => {
    const id = currentId()
    void multi.setEnabledFor(id, false)
    if (id) progressByAcct.set(id, clEmptyProgress())
    return state()
  })
  ipcMain.handle(CL.run, (_e, task: ClTask): ClState => {
    void (multi.driverFor(currentId()) as DriverLike | null)?.run(task)
    return state()
  })
  ipcMain.handle(CL.stop, (_e, task: ClTask): ClState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop(task)
    return state()
  })
  ipcMain.handle(CL.clearLog, (): ClState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Account Cleaner prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(CL.getState)
    ipcMain.removeHandler(CL.setAccount)
    ipcMain.removeHandler(CL.connect)
    ipcMain.removeHandler(CL.disconnect)
    ipcMain.removeHandler(CL.run)
    ipcMain.removeHandler(CL.stop)
    ipcMain.removeHandler(CL.clearLog)
  }
}
