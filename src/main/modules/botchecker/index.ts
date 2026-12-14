import { BrowserWindow, ipcMain } from 'electron'
import { BC, type BcAccountRef, type BcBot, type BcGuildRef, type BcLink, type BcState } from '@shared/botchecker'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import BotCheckerDriver from './check.js'

const flog = moduleLog('botchecker')
const MAX_LOGS = 60

interface StatusEvent {
  link: BcLink
  tag: string | null
  error: string | null
}
interface LogEvent {
  level: string
  text: string
  at: number
}
interface ScanResult {
  ok: boolean
  error?: string
  guild?: { id: string; name: string }
  bots?: BcBot[]
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  listGuilds(): BcGuildRef[]
  scan(guildId: string): Promise<ScanResult>
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
}

export function setupBotChecker(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'botchecker', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Live guild list, scan target, found bots, scanning flag and logs, all kept
  // per account so several accounts stay connected at once (hub rework, Phase 3).
  const guildsByAcct = new Map<string, BcGuildRef[]>()
  const guildIdByAcct = new Map<string, string | null>()
  const botsByAcct = new Map<string, BcBot[]>()
  const scanningByAcct = new Map<string, boolean>()
  const logsByAcct = new Map<string, BcState['logs']>()
  const logsFor = (id: string | null): BcState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): BcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): BcState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as BcLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      guildId: id ? guildIdByAcct.get(id) ?? null : null,
      bots: id ? botsByAcct.get(id) ?? [] : [],
      scanning: id ? scanningByAcct.get(id) === true : false,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(BC.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (BotCheckerDriver as unknown as { new (): DriverLike })()
    driver.on('log', (l) => {
      logsByAcct.set(id, [{ level: l.level, text: l.text, at: l.at }, ...logsFor(id)].slice(0, MAX_LOGS))
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<Record<string, never>>({
    id: 'botchecker',
    nameKey: 'mod.botchecker.name',
    store,
    createDriver,
    onDispose: (id) => {
      guildsByAcct.delete(id)
      guildIdByAcct.delete(id)
      botsByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') {
        const guilds = (multi.driverFor(id) as DriverLike | null)?.listGuilds() ?? []
        guildsByAcct.set(id, guilds)
        flog.info(`compte connecté : ${tg ?? '?'} (${guilds.length} serveurs)`)
      } else {
        guildsByAcct.set(id, [])
        guildIdByAcct.set(id, null)
        botsByAcct.set(id, [])
        if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      }
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(BC.getState, (): BcState => state())
  ipcMain.handle(BC.setAccount, (_e, id: string | null): BcState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(BC.connect, async (): Promise<BcState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(BC.disconnect, (): BcState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(BC.scan, async (_e, gid: string) => {
    const id = currentId()
    const d = multi.driverFor(id) as DriverLike | null
    if (!id || !d) return { ok: false, error: 'compte-hors-ligne', count: 0 }
    scanningByAcct.set(id, true)
    guildIdByAcct.set(id, String(gid))
    push()
    const r = await d.scan(String(gid))
    scanningByAcct.set(id, false)
    if (r.ok && r.bots) botsByAcct.set(id, r.bots)
    push()
    return { ok: r.ok, error: r.error, count: r.bots ? r.bots.length : 0 }
  })
  ipcMain.handle(BC.clearLog, (): BcState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Bot Checker prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(BC.getState)
    ipcMain.removeHandler(BC.setAccount)
    ipcMain.removeHandler(BC.connect)
    ipcMain.removeHandler(BC.disconnect)
    ipcMain.removeHandler(BC.scan)
    ipcMain.removeHandler(BC.clearLog)
  }
}
