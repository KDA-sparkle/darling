import { BrowserWindow, ipcMain } from 'electron'
import {
  EC,
  type EcAccountRef,
  type EcGuildRef,
  type EcLink,
  type EcMode,
  type EcProgress,
  type EcState
} from '@shared/emojicopier'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import EmojiCopierDriver from './emoji.js'

const flog = moduleLog('emojicopier')
const MAX_LOGS = 60

interface StatusEvent {
  link: EcLink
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
  copy(sourceId: string, targetId: string, mode: EcMode): Promise<{ ok: boolean; error?: string }>
  cancel(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: LogEvent) => void): void
  on(event: 'guilds', cb: (g: EcGuildRef[]) => void): void
  on(event: 'progress', cb: (p: EcProgress) => void): void
}

export function setupEmojiCopier(getWindow: () => BrowserWindow | null): () => void {
  // Per-account store (hub rework, Option B). This script has no saved
  // settings of its own: the store only keeps the selected account, in the
  // same file format as every other module.
  const store = createPerAccountStore<Record<string, never>>({ module: 'emojicopier', defaults: {} })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Guild list, copying flag, progress and logs kept per account, so several
  // accounts can copy at once (hub rework, Phase 3).
  const guildsByAcct = new Map<string, EcGuildRef[]>()
  const copyingByAcct = new Map<string, boolean>()
  const progressByAcct = new Map<string, EcProgress | null>()
  const logsByAcct = new Map<string, EcState['logs']>()
  const logsFor = (id: string | null): EcState['logs'] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): EcAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): EcState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as EcLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      guilds: id ? guildsByAcct.get(id) ?? [] : [],
      copying: id ? copyingByAcct.get(id) === true : false,
      progress: id ? progressByAcct.get(id) ?? null : null,
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(EC.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (EmojiCopierDriver as unknown as { new (): DriverLike })()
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
    id: 'emojicopier',
    nameKey: 'mod.emojicopier.name',
    store,
    createDriver,
    onDispose: (id) => {
      guildsByAcct.delete(id)
      progressByAcct.delete(id)
    },
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  ipcMain.handle(EC.getState, (): EcState => state())
  ipcMain.handle(EC.setAccount, (_e, id: string | null): EcState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(EC.connect, async (): Promise<EcState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(EC.disconnect, (): EcState => {
    const id = currentId()
    void multi.setEnabledFor(id, false)
    if (id) {
      guildsByAcct.set(id, [])
      progressByAcct.set(id, null)
    }
    return state()
  })
  ipcMain.handle(
    EC.copy,
    async (_e, opts: { sourceId: string; targetId: string; mode: EcMode }) => {
      const id = currentId()
      const d = multi.driverFor(id) as DriverLike | null
      if (!id || !d) return { ok: false, error: 'compte-hors-ligne' }
      if (copyingByAcct.get(id)) return { ok: false, error: 'Copie déjà en cours' }
      copyingByAcct.set(id, true)
      progressByAcct.set(id, null)
      push()
      const r = await d.copy(String(opts.sourceId), String(opts.targetId), opts.mode)
      copyingByAcct.set(id, false)
      push()
      return r
    }
  )
  ipcMain.handle(EC.cancel, (): EcState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.cancel()
    return state()
  })
  ipcMain.handle(EC.clearLog, (): EcState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    return state()
  })

  flog.info('module Emoji Copier prêt (multi-comptes)')

  return () => {
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(EC.getState)
    ipcMain.removeHandler(EC.setAccount)
    ipcMain.removeHandler(EC.connect)
    ipcMain.removeHandler(EC.disconnect)
    ipcMain.removeHandler(EC.copy)
    ipcMain.removeHandler(EC.cancel)
    ipcMain.removeHandler(EC.clearLog)
  }
}
