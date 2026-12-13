import { BrowserWindow, ipcMain } from 'electron'
import { TB, type TbAccountRef, type TbGuild, type TbLink, type TbProgress, type TbState } from '@shared/transferbans'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeConsumer } from '../../selfbot/consumer'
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

  const driver = new (TransferBansDriver as unknown as { new (): DriverLike })()

  let link: TbLink = 'offline'
  let tag: string | null = null
  let error: string | null = null
  let guilds: TbGuild[] = []
  let progress: TbProgress = { ...IDLE_PROGRESS }
  let logs: TbState['logs'] = []

  const accounts = (): TbAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): TbState => ({ link, tag, error, accountId: currentId(), accounts: accounts(), guilds, progress, logs })

  const push = (): void => {
    getWindow()?.webContents.send(TB.event, state())
  }

  driver.on('status', (s) => {
    link = s.link
    tag = s.tag
    error = s.error
    if (s.link === 'offline') guilds = []
    if (s.link === 'online') flog.info(`compte connecté : ${s.tag ?? '?'}`)
    else if (s.link === 'error') flog.error(`erreur : ${s.error ?? '?'}`)
    push()
  })
  driver.on('log', (l) => {
    logs = [{ level: l.level, text: l.text, at: l.at }, ...logs].slice(0, MAX_LOGS)
    push()
  })
  driver.on('guilds', (g) => {
    guilds = g
    push()
  })
  driver.on('progress', (p) => {
    progress = p
    push()
  })

  const consumer = makeConsumer({
    id: 'transferbans',
    nameKey: 'mod.transferbans.name',
    driver,
    getAccountId: () => currentId(),
    setAccountId: (id) => {
      store.setCurrentAccountId(id)
    },
    onStatus: (l, tg, err) => {
      link = l
      tag = tg
      error = err
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      push()
    }
  })

  ipcMain.handle(TB.getState, (): TbState => state())
  ipcMain.handle(TB.setAccount, (_e, id: string | null): TbState => {
    consumer.setAccount(id || null)
    return state()
  })
  ipcMain.handle(TB.connect, async (): Promise<TbState> => {
    await consumer.connect()
    return state()
  })
  ipcMain.handle(TB.disconnect, (): TbState => {
    consumer.disconnect()
    progress = { ...IDLE_PROGRESS }
    return state()
  })
  ipcMain.handle(TB.refresh, (): TbState => {
    guilds = driver.listGuilds()
    return state()
  })
  ipcMain.handle(TB.transfer, async (_e, sourceId: string, targetId: string) =>
    driver.transfer(String(sourceId || ''), String(targetId || ''))
  )
  ipcMain.handle(TB.cancel, (): TbState => {
    driver.cancel()
    return state()
  })
  ipcMain.handle(TB.clearLog, (): TbState => {
    logs = []
    return state()
  })

  flog.info('module Transfer Bans prêt')

  return () => {
    try {
      consumer.dispose()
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
