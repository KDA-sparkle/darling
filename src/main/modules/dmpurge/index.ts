import { BrowserWindow, ipcMain } from 'electron'
import { DP, DP_DEFAULT_CONFIG, DP_MAX_AMOUNT, type DpAccountRef, type DpConfig, type DpLink, type DpLog, type DpProgress, type DpState } from '@shared/dmpurge'
import { listEntries } from '../../vault'
import { moduleLog } from '../../logging'
import { makeMultiConsumer } from '../../selfbot/multiConsumer'
import { createPerAccountStore } from '../../selfbot/perAccountStore'
import { sbSettings } from '../../selfbot/settings'
import DmPurgeDriver from './dmpurge.js'

const flog = moduleLog('dmpurge')
const MAX_LOGS = 60

interface StatusEvent {
  link: DpLink
  tag: string | null
  error: string | null
}
interface DriverLike {
  useClient(client: unknown): void
  dropClient(): void
  setConfig(config: DpConfig): void
  setEnabled(on: boolean): void
  disconnect(): void
  purge(): Promise<void>
  stop(): void
  on(event: 'status', cb: (s: StatusEvent) => void): void
  on(event: 'log', cb: (l: DpLog) => void): void
  on(event: 'progress', cb: (p: DpProgress) => void): void
}

function sanitizeConfig(c: DpConfig): DpConfig {
  const next = { ...c }
  if (typeof next.channelId === 'string') next.channelId = next.channelId.replace(/\D/g, '')
  next.amount = Math.max(1, Math.min(DP_MAX_AMOUNT, Number(next.amount) || 1))
  return next
}

export function setupDmPurge(getWindow: () => BrowserWindow | null): () => void {
  // Per-account config (hub rework, Option B): each account keeps its own
  // purge settings (channel, amount...).
  const store = createPerAccountStore<DpConfig>({
    module: 'dmpurge',
    defaults: { ...DP_DEFAULT_CONFIG },
    sanitize: sanitizeConfig
  })
  const currentId = (): string | null => store.getCurrentAccountId()

  // Progress and logs kept per account, so several accounts can purge at once
  // (hub rework, Phase 3).
  const IDLE: DpProgress = { running: false, scanned: 0, deleted: 0, failed: 0, target: 0 }
  const progressByAcct = new Map<string, DpProgress>()
  const progressFor = (id: string | null): DpProgress => (id ? progressByAcct.get(id) ?? { ...IDLE } : { ...IDLE })
  const logsByAcct = new Map<string, DpLog[]>()
  const logsFor = (id: string | null): DpLog[] => (id ? logsByAcct.get(id) ?? [] : [])

  const accounts = (): DpAccountRef[] =>
    listEntries().map((e) => ({ id: e.id, label: e.label, username: e.username }))

  const state = (): DpState => {
    const id = currentId()
    const st = multi.statusFor(id)
    return {
      link: st.link as DpLink,
      tag: st.tag,
      error: st.error,
      accountId: id,
      accounts: accounts(),
      config: store.getConfig(id),
      progress: progressFor(id),
      logs: logsFor(id)
    }
  }

  const push = (): void => {
    getWindow()?.webContents.send(DP.event, state())
  }
  const sendIfSelected = (id: string): void => {
    if (id === currentId()) push()
  }

  const createDriver = (id: string): DriverLike => {
    const driver = new (DmPurgeDriver as unknown as { new (): DriverLike })()
    driver.on('progress', (p) => {
      progressByAcct.set(id, p)
      sendIfSelected(id)
    })
    driver.on('log', (l) => {
      logsByAcct.set(id, [l, ...logsFor(id)].slice(0, MAX_LOGS))
      if (l.level === 'error') flog.error(l.text)
      else if (l.level === 'warn') flog.warn(l.text)
      else flog.info(l.text)
      sendIfSelected(id)
    })
    return driver
  }

  const multi = makeMultiConsumer<DpConfig>({
    id: 'dmpurge',
    nameKey: 'mod.dmpurge.name',
    store,
    createDriver,
    onAttach: (id, driver) => (driver as DriverLike).setConfig(store.getConfig(id)),
    onDispose: (id) => progressByAcct.delete(id),
    onStatus: (id, l, tg, err) => {
      if (l === 'online') flog.info(`compte connecté : ${tg ?? '?'}`)
      else if (l === 'error') flog.error(`erreur : ${err ?? '?'}`)
      sendIfSelected(id)
    }
  })

  void multi.resumeSaved()

  // ---- IPC ------------------------------------------------------------------
  ipcMain.handle(DP.getState, (): DpState => state())
  ipcMain.handle(DP.setAccount, (_e, id: string | null): DpState => {
    store.setCurrentAccountId(id || null)
    push()
    return state()
  })
  ipcMain.handle(DP.connect, async (): Promise<DpState> => {
    await multi.setEnabledFor(currentId(), true)
    return state()
  })
  ipcMain.handle(DP.disconnect, (): DpState => {
    void multi.setEnabledFor(currentId(), false)
    return state()
  })
  ipcMain.handle(DP.setConfig, (_e, patch: Partial<DpConfig>): DpState => {
    const id = currentId()
    const next = store.patchConfig(id, patch || {})
    ;(multi.driverFor(id) as DriverLike | null)?.setConfig(next)
    push()
    return state()
  })
  ipcMain.handle(DP.purge, async (): Promise<DpState> => {
    void (multi.driverFor(currentId()) as DriverLike | null)?.purge()
    return state()
  })
  ipcMain.handle(DP.stop, (): DpState => {
    ;(multi.driverFor(currentId()) as DriverLike | null)?.stop()
    return state()
  })
  ipcMain.handle(DP.clearLog, (): DpState => {
    const id = currentId()
    if (id) logsByAcct.set(id, [])
    push()
    return state()
  })

  flog.info('module DM Purge prêt (multi-comptes)')

  // ---- Remote settings (phone): the scalar options only; lists stay on the PC page.
  sbSettings.register('dmpurge', {
    fields: () => [
      { kind: 'text', key: 'channelId', label: 'ID du salon ou du MP', labelEn: 'Channel or DM ID', max: 25 },
      { kind: 'number', key: 'amount', label: 'Nombre de messages à supprimer', labelEn: 'Messages to delete', min: 1, max: 500, step: 1 }
    ],
    getValues: (accountId) => {
      const c = store.getConfig(accountId)
      return { channelId: c.channelId, amount: c.amount }
    },
    setValue: (accountId, key, value) => {
      const next = store.patchConfig(accountId, { [key]: value } as Partial<DpConfig>)
      ;(multi.driverFor(accountId) as DriverLike | null)?.setConfig(next)
      sendIfSelected(accountId)
    }
  })

  return () => {
    sbSettings.unregister('dmpurge')
    try {
      multi.dispose()
    } catch {
      /* noop */
    }
    ipcMain.removeHandler(DP.getState)
    ipcMain.removeHandler(DP.setAccount)
    ipcMain.removeHandler(DP.connect)
    ipcMain.removeHandler(DP.disconnect)
    ipcMain.removeHandler(DP.setConfig)
    ipcMain.removeHandler(DP.purge)
    ipcMain.removeHandler(DP.stop)
    ipcMain.removeHandler(DP.clearLog)
  }
}
