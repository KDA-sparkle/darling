import { BrowserWindow, ipcMain } from 'electron'
import { TYP, type TypAccountRef, type TypLink, type TypRun, type TypState } from '@shared/typingsim'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import TypingSimDriver from './type.js'

const flog = moduleLog('typingsim')
const MAX_LOGS = 60

const IDLE_RUN: TypRun = { running: false, channelId: null, channelName: null, forever: false, endsAt: null }

interface StatusEvent {
  link: TypLink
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
  start(channelId: string, seconds: number): Promise<{ ok: boolean; error?: string }>
  stop(silent?: boolean): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'run', cb: (r: TypRun) => void): void
}

export function setupTypingSim(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'typingsim', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Run state + logs kept per account, so each connected account can type on
  // its own login at the same time (hub rework, Phase 3).
  const runByAcct = new Map<string, TypRun>()
  const runFor = (id: string | null): TypRun => (id ? runByAcct.get(id) ?? { ...IDLE_RUN } : { ...IDLE_RUN })
  const logsByAcct = new Map<string, TypState['logs']>()
  const logsFor = (id: string | null): TypState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): TypAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TypState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as TypLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      run: runFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(TYP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (TypingSimDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('run', (r) => {
      runByAcct.set(id, r)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'typingsim',
    nameKey: 'mod.typingsim.name',
    store,
    createDriver,
    onDispose: (id) => runByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') runByAcct.set(id, { ...IDLE_RUN })
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(TYP.getState, (): TypState => state())
  ipcMain.handle(TYP.setAccount, (_e, id: string | null): TypState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(TYP.connect, async (): Promise<TypState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(TYP.disconnect, (): TypState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(TYP.start, async (_e, channelId: string, seconds: number) => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (!d) return { ok: false, error: 'compte-hors-ligne' }
    return d.start(String(channelId || ''), Number(seconds) || 0)
  })
  ipcMain.handle(TYP.stop, (): TypState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(TYP.clearLog, (): TypState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Typing Simulator prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TYP.getState)
    ipcMain.removeHandler(TYP.setAccount)
    ipcMain.removeHandler(TYP.connect)
    ipcMain.removeHandler(TYP.disconnect)
    ipcMain.removeHandler(TYP.start)
    ipcMain.removeHandler(TYP.stop)
    ipcMain.removeHandler(TYP.clearLog)
  }
}
