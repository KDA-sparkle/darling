import { BrowserWindow, ipcMain } from 'electron'
import { FP, type FpAccountRef, type FpLink, type FpLog, type FpState } from '@shared/fakepings'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import FakePingsDriver from './fake.js'

const flog = moduleLog('fakepings')
const MAX_LOGS = 60

interface StatusEvent {
  link: FpLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
  guildId?: string | null
  channelId?: string | null
  messageId?: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  send(channelId: string, amount: number): Promise<{ ok: boolean; error?: string }>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupFakePings(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'fakepings', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Logs kept per account, so each connected account keeps its own send tail
  // (hub rework, Phase 3).
  const logsByAcct = new Map<string, FpLog[]>()
  const logsFor = (id: string | null): FpLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): FpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): FpState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return { link: st.link as FpLink, tag: st.tag, error: st.error, accountId: id, accounts: accounts(), logs: logsFor(id) }
  }

  const push = (): void => {
    getWindow()?.webContents.send(FP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (FakePingsDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(
        id,
        [{ level: l.level, text: l.text, at: l.at, guildId: l.guildId, channelId: l.channelId, messageId: l.messageId }, ...logsFor(id)].slice(0, MAX_LOGS)
      )
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'fakepings',
    nameKey: 'mod.fakepings.name',
    store,
    createDriver,
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(FP.getState, (): FpState => state())
  ipcMain.handle(FP.setAccount, (_e, id: string | null): FpState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(FP.connect, async (): Promise<FpState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(FP.disconnect, (): FpState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(FP.send, (_e, channelId: string, amount: number) => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (!d) return Promise.resolve({ ok: false, error: 'compte-hors-ligne' })
    return d.send(String(channelId), amount)
  })
  ipcMain.handle(FP.clearLog, (): FpState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Fake Pings prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(FP.getState)
    ipcMain.removeHandler(FP.setAccount)
    ipcMain.removeHandler(FP.connect)
    ipcMain.removeHandler(FP.disconnect)
    ipcMain.removeHandler(FP.send)
    ipcMain.removeHandler(FP.clearLog)
  }
}
