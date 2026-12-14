import { BrowserWindow, ipcMain } from 'electron'
import { TB, type TbAccountRef, type TbGuild, type TbLink, type TbProgress, type TbState } from '@shared/transferbans'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import TransferBansDriver from './transfer.js'

const flog = moduleLog('transferbans')
const MAX_LOGS = 60

const IDLE_PROGRESS: TbProgress = {
  running: false,
  done: 0,
  total: 0,
  ok: 0,
  failed: 0,
  sourceId: null,
  targetId: null
}

interface StatusEvent {
  link: TbLink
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
  listGuilds(): TbGuild[]
  transfer(sourceId: string, targetId: string): Promise<{ ok: boolean; error?: string }>
  cancel(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: TbGuild[]) => void): void
  on(event: 'progress', cb: (p: TbProgress) => void): void
}

export function setupTransferBans(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'transferbans', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Guild list, progress and logs kept per account (hub rework, Phase 3).
  const guildsByAcct = new Map<string, TbGuild[]>()
  const progressByAcct = new Map<string, TbProgress>()
  const progressFor = (id: string | null): TbProgress => (id ? progressByAcct.get(id) ?? { ...IDLE_PROGRESS } : { ...IDLE_PROGRESS })
  const logsByAcct = new Map<string, TbState['logs']>()
  const logsFor = (id: string | null): TbState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): TbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TbState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as TbLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      progress: progressFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(TB.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (TransferBansDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    driver.on('guilds', (g) => {
      guildsByAcct.set(id, g)
      sendIfSelected(id)
    })
    driver.on('progress', (p) => {
      progressByAcct.set(id, p)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'transferbans',
    nameKey: 'mod.transferbans.name',
    store,
    createDriver,
    onDispose: (id) => {
      guildsByAcct.delete(id)
      progressByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l !== 'online') guildsByAcct.set(id, [])
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(TB.getState, (): TbState => state())
  ipcMain.handle(TB.setAccount, (_e, id: string | null): TbState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(TB.connect, async (): Promise<TbState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(TB.disconnect, (): TbState => {
    const id = currentId()
    void multi.setEnabledFor(id, false)
    if (id) progressByAcct.set(id, { ...IDLE_PROGRESS })
    return state()
  })
  ipcMain.handle(TB.refresh, (): TbState => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (id && d) guildsByAcct.set(id, d.listGuilds())
    return state()
  })
  ipcMain.handle(TB.transfer, async (_e, sourceId: string, targetId: string) => {
    const d = multi.driverFor(currentId()) as DriverLike | null
    if (!d) return { ok: false, error: 'compte-hors-ligne' }
    return d.transfer(String(sourceId || ''), String(targetId || ''))
  })
  ipcMain.handle(TB.cancel, (): TbState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.cancel()
    return state()
  })
  ipcMain.handle(TB.clearLog, (): TbState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Transfer Bans prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(TB.getState)
    ipcMain.removeHandler(TB.setAccount)
    ipcMain.removeHandler(TB.connect)
    ipcMain.removeHandler(TB.disconnect)
    ipcMain.removeHandler(TB.refresh)
    ipcMain.removeHandler(TB.transfer)
    ipcMain.removeHandler(TB.cancel)
    ipcMain.removeHandler(TB.clearLog)
  }
}
